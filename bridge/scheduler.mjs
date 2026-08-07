import { randomUUID } from "node:crypto";
import { runCodex } from "./codex-runner.mjs";

const priorityOrder = { urgent: 0, high: 1, medium: 2, low: 3 };

function executable(task) {
  return task.status === "ready" && task.objective?.trim() && task.inputs?.trim() && task.acceptance?.trim();
}

export function planScan(projects, tasks, runs, maxConcurrency) {
  const enabled = new Map(projects.filter((project) => project.enabled).map((project) => [project.id, project]));
  const runningTasks = tasks.filter((task) => task.status === "running");
  const runningProjects = new Set(runningTasks.map((task) => task.projectId));
  const availableSlots = Math.max(0, maxConcurrency - runningTasks.length);
  const selectedProjects = new Set();

  return tasks
    .filter((task) => executable(task) && enabled.has(task.projectId) && !runningProjects.has(task.projectId))
    .sort((a, b) => (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9) || a.createdAt.localeCompare(b.createdAt))
    .filter((task) => {
      if (selectedProjects.has(task.projectId)) return false;
      selectedProjects.add(task.projectId);
      return true;
    })
    .slice(0, availableSlots)
    .map((task) => ({ project: enabled.get(task.projectId), task }));
}

export async function runOneTask({ project, task, store, runner = runCodex }) {
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  await store.updateTask(task.id, { status: "running", runId, blockedReason: "" }, "codex");
  await store.addRun({ id: runId, taskId: task.id, projectId: project.id, status: "running", startedAt });
  await store.addActivity({ taskId: task.id, projectId: project.id, actor: "codex", action: "claimed", detail: "Codex 自动领取任务" });

  const result = await runner(project, task);
  const finishedAt = new Date().toISOString();
  if (result.threadId && !task.threadId && store.bindThread) {
    await store.bindThread(task.id, { threadId: result.threadId });
  }
  await store.addRun({ id: runId, taskId: task.id, projectId: project.id, status: result.ok ? "succeeded" : "failed", summary: result.summary, output: result.output, startedAt, finishedAt });
  if (result.busy) {
    await store.updateTask(task.id, { status: "ready", blockedReason: "" }, "codex");
    await store.addActivity({ taskId: task.id, projectId: project.id, actor: "system", action: "deferred", detail: "原对话正在沟通，本轮自动执行已顺延" });
  } else if (result.ok) {
    await store.updateTask(task.id, { status: "review", resultSummary: result.summary, blockedReason: "" }, "codex");
  } else {
    await store.updateTask(task.id, { status: "blocked", blockedReason: result.summary, resultSummary: result.output?.slice(-2000) }, "codex");
  }
  return result;
}

export function createScheduler(store, { runner = runCodex, prepare = async () => undefined } = {}) {
  let timer = null;
  let scanPromise = null;

  const scan = async () => {
    if (scanPromise) return scanPromise;
    scanPromise = (async () => {
      await prepare();
      const state = store.getState();
      const plan = planScan(state.projects, state.tasks, state.runs, state.settings.maxConcurrency);
      await store.updateSettings({ lastScanAt: new Date().toISOString() });
      await store.addActivity({ actor: "system", action: "scan", detail: plan.length ? `领取 ${plan.length} 个任务` : "没有符合条件的任务" });
      if (state.settings.autoExecution) await Promise.allSettled(plan.map((item) => runOneTask({ ...item, store, runner })));
      return { planned: plan.map((item) => item.task.id), executionEnabled: state.settings.autoExecution };
    })().finally(() => { scanPromise = null; });
    return scanPromise;
  };

  const reschedule = () => {
    if (timer) clearInterval(timer);
    const minutes = store.getState().settings.scanIntervalMinutes;
    timer = setInterval(scan, minutes * 60 * 1000);
    timer.unref?.();
  };

  reschedule();
  return { scan, reschedule, stop: () => timer && clearInterval(timer) };
}

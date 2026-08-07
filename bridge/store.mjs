import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const initialState = () => ({
  projects: [],
  tasks: [],
  runs: [],
  activity: [],
  settings: {
    scanIntervalMinutes: 60,
    maxConcurrency: 3,
    autoExecution: true,
    lastScanAt: null,
  },
  nextTaskNumber: 1,
});

function taskIsExecutable(task) {
  return Boolean(task.objective?.trim() && task.inputs?.trim() && task.acceptance?.trim());
}

const allowedTransitions = {
  inbox: ["ready", "blocked"],
  ready: ["inbox", "running", "blocked"],
  running: ["review", "blocked", "ready"],
  review: ["ready", "completed", "blocked"],
  completed: ["review"],
  blocked: ["inbox", "ready"],
};

export async function createStore(filePath) {
  await mkdir(path.dirname(filePath), { recursive: true });
  let state;
  try {
    state = { ...initialState(), ...JSON.parse(await readFile(filePath, "utf8")) };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    state = initialState();
  }
  state.tasks = state.tasks.map((task) => ({
    ...task,
    threadId: task.threadId || (task.sourceRef?.startsWith("codex-thread:") ? task.sourceRef.slice("codex-thread:".length) : undefined),
  }));
  let writeQueue = Promise.resolve();

  const persist = () => {
    writeQueue = writeQueue.then(async () => {
      const temporaryPath = `${filePath}.tmp`;
      await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
      await rename(temporaryPath, filePath);
    });
    return writeQueue;
  };

  const addActivity = async ({ taskId, projectId, actor = "system", action, detail }) => {
    state.activity.unshift({ id: randomUUID(), taskId, projectId, actor, action, detail, createdAt: new Date().toISOString() });
    state.activity = state.activity.slice(0, 300);
    await persist();
  };

  return {
    getState: () => structuredClone(state),
    async createTask(input) {
      const now = new Date().toISOString();
      const task = {
        id: randomUUID(),
        number: state.nextTaskNumber++,
        projectId: input.projectId || "unassigned",
        title: input.title?.trim() || "未命名任务",
        objective: input.objective?.trim() || "",
        context: input.context?.trim() || "",
        inputs: input.inputs?.trim() || "",
        acceptance: input.acceptance?.trim() || "",
        status: input.status || "inbox",
        priority: input.priority || "medium",
        tags: Array.isArray(input.tags) ? input.tags : [],
        source: input.source || "manual",
        sourceRef: input.sourceRef,
        threadId: input.threadId || (input.sourceRef?.startsWith("codex-thread:") ? input.sourceRef.slice("codex-thread:".length) : undefined),
        startedAt: input.startedAt,
        lastActivityAt: input.lastActivityAt,
        createdAt: now,
        updatedAt: now,
      };
      if (task.status === "ready" && !taskIsExecutable(task)) task.status = "inbox";
      state.tasks.unshift(task);
      await persist();
      await addActivity({ taskId: task.id, projectId: task.projectId, actor: input.actor || "user", action: "created", detail: `创建任务 AL-${task.number}` });
      return structuredClone(task);
    },
    async updateTask(id, patch, actor = "user") {
      const index = state.tasks.findIndex((task) => task.id === id);
      if (index < 0) throw new Error("任务不存在");
      const current = state.tasks[index];
      const next = {
        ...current,
        ...patch,
        id: current.id,
        number: current.number,
        threadId: current.threadId,
        startedAt: current.startedAt,
        lastActivityAt: current.lastActivityAt,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      };
      if (next.status === "completed" && actor !== "user") throw new Error("只有你可以确认任务完成");
      if (patch.status && patch.status !== current.status && !allowedTransitions[current.status]?.includes(patch.status)) {
        throw new Error(`不能从 ${current.status} 直接进入 ${patch.status}`);
      }
      if (next.status === "ready" && !taskIsExecutable(next)) throw new Error("请先补全目标、输入和完成标准");
      state.tasks[index] = next;
      await persist();
      if (patch.status && patch.status !== current.status) {
        await addActivity({ taskId: id, projectId: next.projectId, actor, action: "status_changed", detail: `${current.status} → ${next.status}` });
      }
      return structuredClone(next);
    },
    async deleteTask(id, actor = "user") {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) {
        const error = new Error("任务不存在");
        error.code = "NOT_FOUND";
        throw error;
      }
      if (task.status === "running") {
        const error = new Error("运行中的任务不能删除，请先停止执行");
        error.code = "TASK_RUNNING";
        throw error;
      }
      state.tasks = state.tasks.filter((item) => item.id !== id);
      state.runs = state.runs.filter((run) => run.taskId !== id);
      state.activity.unshift({
        id: randomUUID(),
        taskId: task.id,
        projectId: task.projectId,
        actor,
        action: "deleted",
        detail: `删除看板任务 AL-${task.number}（原 Codex 对话不受影响）`,
        createdAt: new Date().toISOString(),
      });
      state.activity = state.activity.slice(0, 300);
      await persist();
      return structuredClone(task);
    },
    async deleteTasksByStatus(status, actor = "user") {
      if (!new Set(["inbox", "blocked"]).has(status)) {
        const error = new Error("只能批量清理待梳理或已阻塞任务");
        error.code = "INVALID_DELETE_STATUS";
        throw error;
      }
      const removedTasks = state.tasks.filter((task) => task.status === status);
      const taskIds = removedTasks.map((task) => task.id);
      const taskIdSet = new Set(taskIds);
      state.tasks = state.tasks.filter((task) => !taskIdSet.has(task.id));
      state.runs = state.runs.filter((run) => !taskIdSet.has(run.taskId));
      state.activity.unshift({
        id: randomUUID(),
        actor,
        action: "bulk_deleted",
        detail: `批量清理 ${status} 任务 ${taskIds.length} 项（原 Codex 对话不受影响）`,
        createdAt: new Date().toISOString(),
      });
      state.activity = state.activity.slice(0, 300);
      await persist();
      return { removed: taskIds.length, taskIds };
    },
    async bindThread(id, metadata) {
      const index = state.tasks.findIndex((task) => task.id === id);
      if (index < 0) throw new Error("任务不存在");
      const current = state.tasks[index];
      const threadId = String(metadata.threadId || current.threadId || "").trim();
      if (!threadId) throw new Error("缺少 Codex 对话 ID");
      const next = {
        ...current,
        threadId,
        sourceRef: current.sourceRef || `codex-thread:${threadId}`,
        startedAt: metadata.startedAt || current.startedAt,
        lastActivityAt: metadata.lastActivityAt || current.lastActivityAt,
        updatedAt: new Date().toISOString(),
      };
      state.tasks[index] = next;
      await persist();
      return structuredClone(next);
    },
    async syncThreadMetadata(metadataRows) {
      const metadataByThread = new Map((metadataRows || []).map((metadata) => [metadata.threadId, metadata]));
      let changed = false;
      state.tasks = state.tasks.map((task) => {
        const metadata = metadataByThread.get(task.threadId);
        if (!metadata) return task;
        const next = {
          ...task,
          startedAt: metadata.startedAt || task.startedAt,
          lastActivityAt: metadata.lastActivityAt || task.lastActivityAt,
        };
        if (next.startedAt !== task.startedAt || next.lastActivityAt !== task.lastActivityAt) changed = true;
        return next;
      });
      if (changed) await persist();
      return structuredClone(state.tasks);
    },
    async replaceDiscoveredProjects(discovered) {
      const previous = new Map(state.projects.map((project) => [project.id, project]));
      const now = new Date().toISOString();
      state.projects = discovered.map((project) => ({
        priority: 100,
        enabled: false,
        ...previous.get(project.id),
        ...project,
        lastDiscoveredAt: now,
      }));
      await persist();
      return structuredClone(state.projects);
    },
    async setProjectEnabled(id, enabled) {
      const project = state.projects.find((item) => item.id === id);
      if (!project) throw new Error("项目不存在");
      project.enabled = Boolean(enabled);
      await persist();
      return structuredClone(project);
    },
    async updateSettings(patch) {
      state.settings = {
        ...state.settings,
        ...patch,
        scanIntervalMinutes: Math.max(5, Math.min(1440, Number(patch.scanIntervalMinutes ?? state.settings.scanIntervalMinutes))),
        maxConcurrency: Math.max(1, Math.min(8, Number(patch.maxConcurrency ?? state.settings.maxConcurrency))),
      };
      await persist();
      return structuredClone(state.settings);
    },
    async addRun(run) {
      const next = { id: run.id || randomUUID(), ...run };
      const index = state.runs.findIndex((item) => item.id === next.id);
      if (index >= 0) state.runs[index] = { ...state.runs[index], ...next };
      else state.runs.unshift(next);
      state.runs = state.runs.slice(0, 300);
      await persist();
      return structuredClone(next);
    },
    addActivity,
  };
}

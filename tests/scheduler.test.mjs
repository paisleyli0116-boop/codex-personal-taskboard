import assert from "node:assert/strict";
import test from "node:test";

import { createScheduler, planScan, runOneTask } from "../bridge/scheduler.mjs";

const project = { id: "project-a", name: "项目A", path: "/tmp/project-a", enabled: true };
const task = {
  id: "task-1",
  number: 1,
  projectId: "project-a",
  title: "执行任务",
  objective: "产出结果",
  inputs: "输入",
  acceptance: "可验证结果",
  status: "ready",
  priority: "high",
  createdAt: "2026-08-05T00:00:00.000Z",
  updatedAt: "2026-08-05T00:00:00.000Z",
};

test("扫描不会选择未接入项目或同项目的第二个任务", () => {
  const tasks = [task, { ...task, id: "task-2", number: 2 }];
  assert.deepEqual(planScan([project], tasks, [], 3).map((item) => item.task.id), ["task-1"]);
  assert.deepEqual(planScan([{ ...project, enabled: false }], tasks, [], 3), []);
});

test("执行器成功后只进入待审核而不是已完成", async () => {
  const updates = [];
  const fakeStore = {
    updateTask: async (_id, patch) => updates.push(patch),
    addRun: async (run) => run,
    addActivity: async () => undefined,
  };
  const runner = async () => ({ ok: true, summary: "已生成交付物", output: "验证通过" });

  await runOneTask({ project, task, store: fakeStore, runner });

  assert.equal(updates.at(-1).status, "review");
  assert.notEqual(updates.at(-1).status, "completed");
});

test("执行失败时任务进入阻塞并保留原因", async () => {
  const updates = [];
  const fakeStore = {
    updateTask: async (_id, patch) => updates.push(patch),
    addRun: async (run) => run,
    addActivity: async () => undefined,
  };
  const runner = async () => ({ ok: false, summary: "Codex CLI 不可用", output: "not found" });

  await runOneTask({ project, task, store: fakeStore, runner });

  assert.equal(updates.at(-1).status, "blocked");
  assert.match(updates.at(-1).blockedReason, /Codex CLI/);
});

test("原对话正忙时自动调度退回可执行而不是误判为阻塞", async () => {
  const updates = [];
  const fakeStore = {
    updateTask: async (_id, patch) => updates.push(patch),
    addRun: async (run) => run,
    addActivity: async () => undefined,
  };
  const runner = async () => ({ ok: false, busy: true, summary: "对话正在人工沟通", output: "busy" });

  await runOneTask({ project, task, store: fakeStore, runner });

  assert.equal(updates.at(-1).status, "ready");
});

test("首次自动执行取得对话 ID 后绑定回任务", async () => {
  const bindings = [];
  const fakeStore = {
    updateTask: async () => undefined,
    bindThread: async (id, metadata) => bindings.push({ id, metadata }),
    addRun: async (run) => run,
    addActivity: async () => undefined,
  };
  const runner = async () => ({ ok: true, summary: "完成", output: "ok", threadId: "thread-created" });

  await runOneTask({ project, task, store: fakeStore, runner });

  assert.deepEqual(bindings, [{ id: "task-1", metadata: { threadId: "thread-created" } }]);
});

test("每轮调度会先执行准备步骤再制定执行计划", async () => {
  const state = {
    projects: [project],
    tasks: [],
    runs: [],
    settings: { maxConcurrency: 3, scanIntervalMinutes: 60, autoExecution: false },
  };
  const store = {
    getState: () => structuredClone(state),
    updateSettings: async (patch) => Object.assign(state.settings, patch),
    addActivity: async () => undefined,
  };
  const prepare = async () => state.tasks.push(task);
  const scheduler = createScheduler(store, { prepare });

  const result = await scheduler.scan();
  scheduler.stop();

  assert.deepEqual(result.planned, ["task-1"]);
});

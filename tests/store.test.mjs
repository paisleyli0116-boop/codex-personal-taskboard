import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createStore } from "../bridge/store.mjs";

test("任务在服务重启后仍然存在", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-store-"));
  const first = await createStore(path.join(dir, "state.json"));
  const created = await first.createTask({
    projectId: "project-a",
    title: "持久化任务",
    objective: "保存状态",
    inputs: "测试数据",
    acceptance: "重启后仍可读取",
  });

  const second = await createStore(path.join(dir, "state.json"));
  assert.equal(second.getState().tasks[0].id, created.id);
  const persisted = await readFile(path.join(dir, "state.json"), "utf8");
  assert.doesNotThrow(() => JSON.parse(persisted));
});

test("项目接入状态可以更新且不会删除项目", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-projects-"));
  const store = await createStore(path.join(dir, "state.json"));
  await store.replaceDiscoveredProjects([
    { id: "project-a", name: "个人工作助理", path: "/tmp/project-a", kind: "local", isGit: true },
  ]);
  await store.setProjectEnabled("project-a", true);

  assert.equal(store.getState().projects[0].enabled, true);
  await store.setProjectEnabled("project-a", false);
  assert.equal(store.getState().projects[0].enabled, false);
  assert.equal(store.getState().projects.length, 1);
});

test("Codex 不能直接把任务更新为完成", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-review-"));
  const store = await createStore(path.join(dir, "state.json"));
  const task = await store.createTask({ projectId: "project-a", title: "审核门" });

  await assert.rejects(
    store.updateTask(task.id, { status: "completed" }, "codex"),
    /只有你可以确认任务完成/,
  );
});

test("任务不能跳过状态流程直接进入进行中", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-transition-"));
  const store = await createStore(path.join(dir, "state.json"));
  const task = await store.createTask({ projectId: "project-a", title: "状态流程" });

  await assert.rejects(
    store.updateTask(task.id, { status: "running" }, "user"),
    /不能从 inbox 直接进入 running/,
  );
});

test("任务可以绑定原 Codex 对话且开始时间不能被普通编辑覆盖", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-thread-binding-"));
  const store = await createStore(path.join(dir, "state.json"));
  const task = await store.createTask({ projectId: "project-a", title: "原对话任务", sourceRef: "codex-thread:thread-7" });

  assert.equal(task.threadId, "thread-7");
  const bound = await store.bindThread(task.id, {
    threadId: "thread-7",
    startedAt: "2026-08-05T08:00:00.000Z",
    lastActivityAt: "2026-08-05T09:00:00.000Z",
  });
  await store.updateTask(task.id, { startedAt: "2030-01-01T00:00:00.000Z" }, "user");

  assert.equal(bound.startedAt, "2026-08-05T08:00:00.000Z");
  assert.equal(store.getState().tasks[0].startedAt, "2026-08-05T08:00:00.000Z");
  const restarted = await createStore(path.join(dir, "state.json"));
  assert.equal(restarted.getState().tasks[0].threadId, "thread-7");
});

test("旧任务可以批量补回原对话开始时间", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-thread-sync-"));
  const store = await createStore(path.join(dir, "state.json"));
  await store.createTask({ projectId: "project-a", title: "旧任务", sourceRef: "codex-thread:thread-old" });

  assert.equal(typeof store.syncThreadMetadata, "function");
  await store.syncThreadMetadata([{
    threadId: "thread-old",
    startedAt: "2026-07-01T08:30:00.000Z",
    lastActivityAt: "2026-08-05T09:30:00.000Z",
  }]);

  assert.equal(store.getState().tasks[0].startedAt, "2026-07-01T08:30:00.000Z");
  assert.equal(store.getState().tasks[0].lastActivityAt, "2026-08-05T09:30:00.000Z");
});

test("可以删除非运行任务及其执行记录，但运行中的任务不能删除", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-delete-"));
  const store = await createStore(path.join(dir, "state.json"));
  const removable = await store.createTask({ projectId: "project-a", title: "可删除任务" });
  const running = await store.createTask({ projectId: "project-a", title: "运行任务", status: "running" });
  await store.addRun({ id: "run-removable", taskId: removable.id, status: "completed" });
  await store.addRun({ id: "run-running", taskId: running.id, status: "running" });

  const deleted = await store.deleteTask(removable.id);

  assert.equal(deleted.id, removable.id);
  assert.equal(store.getState().tasks.some((task) => task.id === removable.id), false);
  assert.equal(store.getState().runs.some((run) => run.taskId === removable.id), false);
  assert.equal(store.getState().activity[0].action, "deleted");
  await assert.rejects(
    store.deleteTask(running.id),
    (error) => error.code === "TASK_RUNNING" && /运行中的任务不能删除/.test(error.message),
  );
});

test("批量清理只允许待梳理和已阻塞，并同时清理关联执行记录", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-bulk-delete-"));
  const store = await createStore(path.join(dir, "state.json"));
  const inbox = await store.createTask({ projectId: "project-a", title: "待梳理任务" });
  const blocked = await store.createTask({ projectId: "project-a", title: "阻塞任务", status: "blocked" });
  const review = await store.createTask({ projectId: "project-a", title: "待审核任务", status: "review" });
  await store.addRun({ id: "run-inbox", taskId: inbox.id, status: "failed" });
  await store.addRun({ id: "run-blocked", taskId: blocked.id, status: "failed" });
  await store.addRun({ id: "run-review", taskId: review.id, status: "completed" });

  const result = await store.deleteTasksByStatus("inbox");

  assert.deepEqual(result, { removed: 1, taskIds: [inbox.id] });
  assert.equal(store.getState().tasks.some((task) => task.id === inbox.id), false);
  assert.equal(store.getState().runs.some((run) => run.taskId === inbox.id), false);
  assert.equal(store.getState().tasks.some((task) => task.id === blocked.id), true);
  assert.equal(store.getState().tasks.some((task) => task.id === review.id), true);
  assert.equal(store.getState().activity[0].action, "bulk_deleted");
  await assert.rejects(
    store.deleteTasksByStatus("review"),
    (error) => error.code === "INVALID_DELETE_STATUS" && /只能批量清理/.test(error.message),
  );
});

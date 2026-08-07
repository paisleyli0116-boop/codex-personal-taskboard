import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createBridgeServer } from "../bridge/server.mjs";

test("本机桥接可以发现项目、创建任务并读取状态", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-server-"));
  const bridge = await createBridgeServer({
    dataPath: path.join(dir, "state.json"),
    discoverProjects: async () => [{ id: "project-a", name: "项目A", path: dir, kind: "local", isGit: false }],
  });
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const address = bridge.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const projectsResponse = await fetch(`${baseUrl}/api/projects/discover`, { method: "POST" });
  assert.equal(projectsResponse.status, 200);
  assert.equal((await projectsResponse.json()).projects[0].name, "项目A");

  const taskResponse = await fetch(`${baseUrl}/api/tasks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectId: "project-a", title: "新任务" }),
  });
  assert.equal(taskResponse.status, 201);

  const state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(state.tasks[0].title, "新任务");
  assert.equal(state.settings.scanIntervalMinutes, 60);
});

test("跨站来源不能调用本机桥接", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-cors-"));
  const bridge = await createBridgeServer({ dataPath: path.join(dir, "state.json"), discoverProjects: async () => [] });
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const address = bridge.server.address();

  const response = await fetch(`http://127.0.0.1:${address.port}/api/state`, { headers: { origin: "https://evil.example" } });
  assert.equal(response.status, 403);
});

test("任务接口支持安全单删和受限批量清理", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-delete-api-"));
  const bridge = await createBridgeServer({ dataPath: path.join(dir, "state.json"), discoverProjects: async () => [] });
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const baseUrl = `http://127.0.0.1:${bridge.server.address().port}`;
  const create = async (title, status = "inbox") => (await (await fetch(`${baseUrl}/api/tasks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectId: "unassigned", title, status }),
  })).json()).task;
  const removable = await create("可删除");
  await create("运行中", "running");
  await create("已阻塞", "blocked");

  const deleted = await fetch(`${baseUrl}/api/tasks/${removable.id}`, { method: "DELETE" });
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).task.id, removable.id);

  const running = bridge.store.getState().tasks.find((task) => task.status === "running");
  const runningResponse = await fetch(`${baseUrl}/api/tasks/${running.id}`, { method: "DELETE" });
  assert.equal(runningResponse.status, 409);

  const bulk = await fetch(`${baseUrl}/api/tasks?status=blocked`, { method: "DELETE" });
  assert.equal(bulk.status, 200);
  assert.equal((await bulk.json()).removed, 1);

  const forbiddenBulk = await fetch(`${baseUrl}/api/tasks?status=review`, { method: "DELETE" });
  assert.equal(forbiddenBulk.status, 400);
});

test("普通扫描不会导入 Codex 对话，只有显式选择后才写入看板", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-threads-"));
  const bridge = await createBridgeServer({
    dataPath: path.join(dir, "state.json"),
    discoverProjects: async () => [{ id: "project-a", name: "项目A", path: dir, kind: "local", isGit: false }],
    discoverThreads: async () => [{
      projectId: "project-a",
      title: "Codex 中的真实任务",
      objective: "推进真实任务",
      context: "来自 Codex 左侧任务 thread-1",
      inputs: "沿用原任务上下文",
      acceptance: "",
      status: "inbox",
      priority: "medium",
      tags: ["Codex任务"],
      source: "candidate",
      sourceRef: "codex-thread:thread-1",
      threadId: "thread-1",
      actor: "codex",
    }],
  });
  await bridge.store.replaceDiscoveredProjects(await bridge.store.getState().projects);
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const address = bridge.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  await fetch(`${baseUrl}/api/projects/discover`, { method: "POST" });
  await fetch(`${baseUrl}/api/projects/project-a`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: true }),
  });
  const scanResponse = await fetch(`${baseUrl}/api/candidates/scan`, { method: "POST" });
  assert.equal(scanResponse.status, 200);
  assert.equal(bridge.store.getState().tasks.length, 0);

  const candidatesResponse = await fetch(`${baseUrl}/api/threads/candidates`);
  const candidatesPayload = await candidatesResponse.json();
  assert.equal(candidatesResponse.status, 200);
  assert.equal(candidatesPayload.candidates[0].threadId, "thread-1");
  assert.equal(bridge.store.getState().tasks.length, 0);

  const importResponse = await fetch(`${baseUrl}/api/threads/import`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadIds: ["thread-1"] }),
  });
  const importPayload = await importResponse.json();
  assert.equal(importResponse.status, 201);
  assert.equal(importPayload.created[0].sourceRef, "codex-thread:thread-1");
  assert.equal(bridge.store.getState().tasks[0].title, "Codex 中的真实任务");

  const duplicateResponse = await fetch(`${baseUrl}/api/threads/import`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadIds: ["thread-1"] }),
  });
  assert.equal(duplicateResponse.status, 201);
  assert.equal((await duplicateResponse.json()).created.length, 0);
});

test("不同项目中相同文件行号的候选事项不会互相覆盖", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-multi-project-"));
  const projectA = path.join(dir, "project-a");
  const projectB = path.join(dir, "project-b");
  await mkdir(projectA);
  await mkdir(projectB);
  await writeFile(path.join(projectA, "README.md"), "- [ ] TODO: 项目A事项\n");
  await writeFile(path.join(projectB, "README.md"), "- [ ] TODO: 项目B事项\n");
  const bridge = await createBridgeServer({
    dataPath: path.join(dir, "state.json"),
    discoverProjects: async () => [
      { id: "project-a", name: "项目A", path: projectA, kind: "local", isGit: false },
      { id: "project-b", name: "项目B", path: projectB, kind: "local", isGit: false },
    ],
    discoverThreads: async () => [],
  });
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const baseUrl = `http://127.0.0.1:${bridge.server.address().port}`;
  await fetch(`${baseUrl}/api/projects/discover`, { method: "POST" });
  for (const projectId of ["project-a", "project-b"]) {
    await fetch(`${baseUrl}/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
  }

  const payload = await (await fetch(`${baseUrl}/api/candidates/scan`, { method: "POST" })).json();

  assert.equal(payload.created.length, 2);
  assert.deepEqual(new Set(payload.created.map((task) => task.projectId)), new Set(["project-a", "project-b"]));
});

test("任务接口读取并续接同一条 Codex 对话", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-conversation-"));
  const conversation = {
    threadId: "thread-1",
    title: "原始对话",
    cwd: dir,
    startedAt: "2026-08-05T08:00:00.000Z",
    lastActivityAt: "2026-08-05T09:00:00.000Z",
    messages: [{ id: "message-1", role: "user", content: "开始任务", createdAt: "2026-08-05T08:00:00.000Z" }],
    details: [],
  };
  const bridge = await createBridgeServer({
    dataPath: path.join(dir, "state.json"),
    discoverProjects: async () => [{ id: "project-a", name: "项目A", path: dir, kind: "local", isGit: false }],
    discoverThreadMetadata: async () => [{ threadId: "thread-1", startedAt: conversation.startedAt, lastActivityAt: conversation.lastActivityAt }],
    readConversation: async () => conversation,
    runCodexTask: async () => ({ ok: true, summary: "Codex 已回复", output: "ok", threadId: "thread-1" }),
  });
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const baseUrl = `http://127.0.0.1:${bridge.server.address().port}`;
  await fetch(`${baseUrl}/api/projects/discover`, { method: "POST" });
  const task = await (await fetch(`${baseUrl}/api/tasks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectId: "project-a", title: "对话任务", sourceRef: "codex-thread:thread-1" }),
  })).json();

  const readResponse = await fetch(`${baseUrl}/api/tasks/${task.task.id}/conversation`);
  assert.equal(readResponse.status, 200);
  assert.equal((await readResponse.json()).conversation.messages[0].content, "开始任务");

  const sendResponse = await fetch(`${baseUrl}/api/tasks/${task.task.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "继续推进" }),
  });
  const sendPayload = await sendResponse.json();
  assert.equal(sendResponse.status, 200);
  assert.equal(sendPayload.result.threadId, "thread-1");
  assert.equal(sendPayload.conversation.threadId, "thread-1");

  const emptyResponse = await fetch(`${baseUrl}/api/tasks/${task.task.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "   " }),
  });
  assert.equal(emptyResponse.status, 400);
});

test("同一条 Codex 对话执行中拒绝第二次发送", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-taskboard-conversation-lock-"));
  let releaseRun;
  const runFinished = new Promise((resolve) => { releaseRun = resolve; });
  const bridge = await createBridgeServer({
    dataPath: path.join(dir, "state.json"),
    discoverProjects: async () => [{ id: "project-a", name: "项目A", path: dir, kind: "local", isGit: false }],
    discoverThreadMetadata: async () => [],
    readConversation: async () => ({ threadId: "thread-lock", messages: [], details: [] }),
    runCodexTask: async () => runFinished,
  });
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const baseUrl = `http://127.0.0.1:${bridge.server.address().port}`;
  await fetch(`${baseUrl}/api/projects/discover`, { method: "POST" });
  const { task } = await (await fetch(`${baseUrl}/api/tasks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectId: "project-a", title: "锁定任务", threadId: "thread-lock" }),
  })).json();
  const send = () => fetch(`${baseUrl}/api/tasks/${task.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "继续" }),
  });

  const firstRequest = send();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const secondResponse = await send();
  assert.equal(secondResponse.status, 409);
  releaseRun({ ok: true, summary: "完成", output: "ok", threadId: "thread-lock" });
  assert.equal((await firstRequest).status, 200);
});

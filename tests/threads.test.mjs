import assert from "node:assert/strict";
import test from "node:test";

import * as threads from "../bridge/threads.mjs";

const { normalizeCodexThreadCandidates } = threads;

test("已接入项目的 Codex 左侧任务会成为可手动导入的候选项", () => {
  const candidates = normalizeCodexThreadCandidates({
    projects: [{ id: "project-a", path: "/work/a", enabled: true }],
    rows: [{
      id: "thread-1",
      cwd: "/work/a",
      name: null,
      title: "很长的内部标题",
      preview: "完成首页改版",
      first_user_message: "请完成首页改版",
      created_at_ms: 1785800000000,
      updated_at_ms: 1785900000000,
    }],
    existingSourceRefs: new Set(),
  });

  assert.deepEqual(candidates, [{
    projectId: "project-a",
    title: "完成首页改版",
    objective: "请完成首页改版",
    context: "来自 Codex 左侧任务 thread-1",
    inputs: "继续使用原 Codex 任务中的上下文和项目文件。",
    acceptance: "",
    status: "inbox",
    priority: "medium",
    tags: ["Codex任务"],
    source: "candidate",
    sourceRef: "codex-thread:thread-1",
    threadId: "thread-1",
    startedAt: "2026-08-03T23:33:20.000Z",
    lastActivityAt: "2026-08-05T03:20:00.000Z",
    actor: "codex",
  }]);
});

test("手动导入候选忽略未接入项目和已经导入的 Codex 任务", () => {
  const rows = [
    { id: "thread-1", cwd: "/work/a", preview: "任务一", first_user_message: "任务一" },
    { id: "thread-2", cwd: "/work/b", preview: "任务二", first_user_message: "任务二" },
  ];
  const candidates = normalizeCodexThreadCandidates({
    projects: [{ id: "project-a", path: "/work/a", enabled: true }],
    rows,
    existingSourceRefs: new Set(["codex-thread:thread-1"]),
  });

  assert.deepEqual(candidates, []);
});

test("对话时间线保留用户与 Codex 消息并折叠工具调用", () => {
  assert.equal(typeof threads.parseCodexConversationLines, "function");
  const parsed = threads.parseCodexConversationLines([
    JSON.stringify({ timestamp: "2026-08-05T10:00:00.000Z", type: "event_msg", payload: { type: "user_message", message: "请继续推进" } }),
    JSON.stringify({ timestamp: "2026-08-05T10:00:01.000Z", type: "response_item", payload: { type: "function_call", name: "exec_command", arguments: '{"cmd":"npm test"}' } }),
    JSON.stringify({ timestamp: "2026-08-05T10:00:02.000Z", type: "event_msg", payload: { type: "agent_message", message: "测试已经通过" } }),
  ]);

  assert.deepEqual(parsed.messages, [
    { id: "message-1", role: "user", content: "请继续推进", createdAt: "2026-08-05T10:00:00.000Z" },
    { id: "message-2", role: "assistant", content: "测试已经通过", createdAt: "2026-08-05T10:00:02.000Z" },
  ]);
  assert.deepEqual(parsed.details, [
    { id: "detail-1", kind: "tool", title: "exec_command", content: '{"cmd":"npm test"}', createdAt: "2026-08-05T10:00:01.000Z" },
  ]);
});

test("Codex 对话元数据统一转换为看板时间字段", () => {
  assert.equal(typeof threads.normalizeCodexThreadMetadata, "function");
  assert.deepEqual(threads.normalizeCodexThreadMetadata([{
    id: "thread-9",
    created_at_ms: 1785800000000,
    updated_at_ms: 1785900000000,
  }]), [{
    threadId: "thread-9",
    startedAt: "2026-08-03T23:33:20.000Z",
    lastActivityAt: "2026-08-05T03:20:00.000Z",
  }]);
});

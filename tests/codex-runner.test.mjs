import assert from "node:assert/strict";
import test from "node:test";

import * as runner from "../bridge/codex-runner.mjs";

const { buildCodexArgs } = runner;

test("执行命令只使用当前 Codex CLI 支持的参数", () => {
  const args = buildCodexArgs(
    { path: "/tmp/project-a" },
    { number: 1, title: "测试", objective: "验证", inputs: "输入", acceptance: "输出 ok" },
  );

  assert.deepEqual(args.slice(0, 7), [
    "exec",
    "--json",
    "--skip-git-repo-check",
    "-C",
    "/tmp/project-a",
    "-s",
    "workspace-write",
  ]);
  assert.equal(args.includes("-a"), false);
  assert.equal(args.includes("never"), false);
});

test("已绑定任务恢复原 Codex 对话而不是创建新会话", () => {
  const args = buildCodexArgs(
    { path: "/tmp/project-a" },
    { threadId: "019f-thread-1", number: 2, title: "继续任务", objective: "继续推进", inputs: "沿用对话", acceptance: "提交结果" },
    "继续执行当前任务",
  );

  assert.deepEqual(args, [
    "exec",
    "resume",
    "--json",
    "--skip-git-repo-check",
    "019f-thread-1",
    "继续执行当前任务",
  ]);
});

test("新执行可以从 Codex JSONL 输出取得新对话 ID", () => {
  assert.equal(typeof runner.extractThreadId, "function");
  assert.equal(runner.extractThreadId([
    '{"type":"thread.started","thread_id":"019f-new-thread"}',
    '{"type":"item.completed","item":{"type":"agent_message","text":"完成"}}',
  ].join("\n")), "019f-new-thread");
});

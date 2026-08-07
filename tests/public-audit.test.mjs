import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { auditPublicTree } from "../scripts/audit-public-tree.mjs";

test("公开树审计拒绝个人路径、任务数据、对话 ID 和秘密", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "taskboard-audit-bad-"));
  const exampleThreadId = ["019fd291", "9241", "7c71", "922a", "2342a354756c"].join("-");
  await mkdir(path.join(dir, "bridge", "data"), { recursive: true });
  await writeFile(path.join(dir, "README.md"), "本机路径 /Users/example/private\n");
  await writeFile(path.join(dir, "conversation.txt"), `codex-thread:${exampleThreadId}\n`);
  await writeFile(path.join(dir, "token.txt"), "ghp_abcdefghijklmnopqrstuvwxyz123456\n");
  await writeFile(path.join(dir, "bridge", "data", "state.json"), '{"tasks":[]}\n');

  const violations = await auditPublicTree(dir);

  assert.deepEqual(new Set(violations.map((item) => item.rule)), new Set(["personal-home-path", "codex-thread-id", "github-token", "private-runtime-data"]));
});

test("公开树审计允许普通文档和源代码", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "taskboard-audit-good-"));
  await mkdir(path.join(dir, "app"));
  await writeFile(path.join(dir, "README.md"), "数据保存在 $HOME 下的本机目录。\n");
  await writeFile(path.join(dir, "app", "example.mjs"), "export const ok = true;\n");

  assert.deepEqual(await auditPublicTree(dir), []);
});

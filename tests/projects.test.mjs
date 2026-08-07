import assert from "node:assert/strict";
import test from "node:test";

import { normalizeProjectPaths } from "../bridge/projects.mjs";

test("项目发现过滤无法直接执行且没有名称的 ChatGPT 缓存目录", () => {
  const paths = [
    "/workspace/example/.codex/.chatgpt-projects/g-p-123",
    "/workspace/example/AI-Projects/项目一：个人ip",
    "/workspace/example/AI-Projects/项目一：个人ip",
  ];

  assert.deepEqual(normalizeProjectPaths(paths), ["/workspace/example/AI-Projects/项目一：个人ip"]);
});

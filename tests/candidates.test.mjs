import assert from "node:assert/strict";
import test from "node:test";

import { extractCandidateLines } from "../bridge/candidates.mjs";

test("候选识别只提取未完成标记并保留来源行号", () => {
  const content = [
    "# 项目交接",
    "- [ ] TODO: 完成真实发布验证",
    "- [x] TODO: 已经完成的旧任务",
    "下一步：整理客户反馈",
    "普通说明文字",
  ].join("\n");

  assert.deepEqual(extractCandidateLines(content), [
    { title: "完成真实发布验证", line: 2 },
    { title: "整理客户反馈", line: 4 },
  ]);
});

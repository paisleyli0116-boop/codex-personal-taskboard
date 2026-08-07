import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";

import { renderLaunchAgents } from "../scripts/launch-agents.mjs";

const execFileAsync = promisify(execFile);

test("LaunchAgent 配置根据安装目录动态生成并通过系统校验", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "任务面板 安装-"));
  const rootDir = path.join(dir, "含空格与中文 & 符号");
  const rendered = renderLaunchAgents({
    rootDir,
    nodePath: "/opt/example/bin/node",
    npmPath: "/opt/example/bin/npm",
    logDir: path.join(rootDir, "logs"),
  });

  for (const [name, source] of Object.entries(rendered)) {
    const filePath = path.join(dir, `${name}.plist`);
    await writeFile(filePath, source, "utf8");
    await execFileAsync("plutil", ["-lint", filePath]);
    assert.doesNotMatch(source, /\/Users\/[^/]+\//);
    assert.match(source, new RegExp(rootDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("&", "&amp;")));
  }
  assert.match(rendered.bridge, /bridge\/server\.mjs/);
  assert.match(rendered.bridge, /com\.codex-personal-taskboard\.bridge/);
  assert.match(rendered.web, /com\.codex-personal-taskboard\.web/);
});

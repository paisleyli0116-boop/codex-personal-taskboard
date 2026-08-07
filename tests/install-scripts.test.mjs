import assert from "node:assert/strict";
import { access, cp, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);
const sourceRoot = fileURLToPath(new URL("..", import.meta.url));

test("安装脚本在任意目录生成服务配置，卸载默认保留任务数据", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "任务面板 安装测试-"));
  const installRoot = path.join(tempRoot, "Codex 面板副本");
  const agentsDir = path.join(tempRoot, "Launch Agents");
  const ignored = new Set([".git", ".next", ".wrangler", "dist", "node_modules", "logs"]);
  await cp(sourceRoot, installRoot, {
    recursive: true,
    filter: (source) => {
      const relative = path.relative(sourceRoot, source);
      return !relative.split(path.sep).some((part) => ignored.has(part)) && !relative.startsWith(path.join("bridge", "data"));
    },
  });
  await execFileAsync("zsh", [path.join(installRoot, "scripts", "install-local.sh"), "--launch-agents-dir", agentsDir, "--no-load"], { cwd: installRoot, timeout: 120_000 });

  for (const name of ["com.codex-personal-taskboard.bridge.plist", "com.codex-personal-taskboard.web.plist"]) {
    const plistPath = path.join(agentsDir, name);
    await access(plistPath);
    await execFileAsync("plutil", ["-lint", plistPath]);
    assert.match(await readFile(plistPath, "utf8"), /Codex 面板副本/);
  }

  const statePath = path.join(installRoot, "bridge", "data", "state.json");
  await mkdir(path.dirname(statePath), { recursive: true });
  await writeFile(statePath, '{"tasks":[]}\n', "utf8");
  await execFileAsync("zsh", [path.join(installRoot, "scripts", "uninstall-local.sh"), "--launch-agents-dir", agentsDir, "--no-load"], { cwd: installRoot });

  await access(statePath);
  await assert.rejects(access(path.join(agentsDir, "com.codex-personal-taskboard.bridge.plist")));
  await assert.rejects(access(path.join(agentsDir, "com.codex-personal-taskboard.web.plist")));
});

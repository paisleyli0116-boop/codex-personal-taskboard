import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function plist({ label, arguments: programArguments, rootDir, logDir, stdoutName, stderrName, executableDirs }) {
  const argumentsXml = programArguments.map((argument) => `    <string>${escapeXml(argument)}</string>`).join("\n");
  const pathValue = [...new Set([...executableDirs, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"])].join(":");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${argumentsXml}
  </array>
  <key>WorkingDirectory</key>
  <string>${escapeXml(rootDir)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${escapeXml(pathValue)}</string>
  </dict>
  <key>StandardOutPath</key>
  <string>${escapeXml(path.join(logDir, stdoutName))}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(path.join(logDir, stderrName))}</string>
</dict>
</plist>
`;
}

export function renderLaunchAgents({ rootDir, nodePath, npmPath, logDir = path.join(rootDir, "logs") }) {
  const resolvedRoot = path.resolve(rootDir);
  const executableDirs = [path.dirname(nodePath), path.dirname(npmPath)];
  return {
    bridge: plist({
      label: "com.codex-personal-taskboard.bridge",
      arguments: [nodePath, path.join(resolvedRoot, "bridge", "server.mjs")],
      rootDir: resolvedRoot,
      logDir: path.resolve(logDir),
      stdoutName: "bridge.log",
      stderrName: "bridge-error.log",
      executableDirs,
    }),
    web: plist({
      label: "com.codex-personal-taskboard.web",
      arguments: [npmPath, "run", "start"],
      rootDir: resolvedRoot,
      logDir: path.resolve(logDir),
      stdoutName: "web.log",
      stderrName: "web-error.log",
      executableDirs,
    }),
  };
}

function readOption(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

async function main() {
  const rootDir = readOption("--root", process.cwd());
  const outputDir = readOption("--output", path.join(process.env.HOME || "", "Library", "LaunchAgents"));
  const nodePath = readOption("--node", process.execPath);
  const npmPath = readOption("--npm", path.join(path.dirname(process.execPath), "npm"));
  const logDir = readOption("--logs", path.join(rootDir, "logs"));
  if (!rootDir || !outputDir || !nodePath || !npmPath) throw new Error("缺少 LaunchAgent 生成参数");
  await mkdir(outputDir, { recursive: true });
  await mkdir(logDir, { recursive: true });
  const rendered = renderLaunchAgents({ rootDir, nodePath, npmPath, logDir });
  await Promise.all([
    writeFile(path.join(outputDir, "com.codex-personal-taskboard.bridge.plist"), rendered.bridge, "utf8"),
    writeFile(path.join(outputDir, "com.codex-personal-taskboard.web.plist"), rendered.web, "utf8"),
  ]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

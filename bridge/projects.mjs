import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { access, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function idForPath(cwd) {
  return `local-${createHash("sha1").update(cwd).digest("hex").slice(0, 20)}`;
}

export function normalizeProjectPaths(paths) {
  return [...new Set(paths)].filter((cwd) => !cwd.includes(`${path.sep}.codex${path.sep}.chatgpt-projects${path.sep}`));
}

export async function discoverCodexProjects() {
  const candidates = new Set();
  const databasePaths = [
    path.join(os.homedir(), ".codex", "state_5.sqlite"),
    path.join(os.homedir(), ".codex", "sqlite", "state_5.sqlite"),
  ];

  for (const databasePath of databasePaths) {
    if (!(await exists(databasePath))) continue;
    try {
      const { stdout } = await execFileAsync("sqlite3", ["-json", databasePath, "SELECT DISTINCT cwd FROM threads WHERE archived = 0 AND cwd != '' ORDER BY recency_at DESC LIMIT 80;"]);
      for (const row of JSON.parse(stdout || "[]")) candidates.add(row.cwd);
      break;
    } catch {
      // Continue with filesystem fallbacks when the local Codex schema changes.
    }
  }

  const projects = [];
  for (const cwd of normalizeProjectPaths(candidates)) {
    try {
      const info = await stat(cwd);
      if (!info.isDirectory()) continue;
      projects.push({
        id: idForPath(cwd),
        name: path.basename(cwd) || cwd,
        path: cwd,
        kind: "local",
        isGit: await exists(path.join(cwd, ".git")),
      });
    } catch {
      // Ignore stale project locations.
    }
  }
  return projects;
}

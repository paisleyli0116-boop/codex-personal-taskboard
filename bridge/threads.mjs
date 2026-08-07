import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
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

function cleanTitle(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^\[[^\]]+\]\s*/, "")
    .trim()
    .slice(0, 96);
}

async function findCodexDatabasePath() {
  const databasePaths = [
    path.join(os.homedir(), ".codex", "state_5.sqlite"),
    path.join(os.homedir(), ".codex", "sqlite", "state_5.sqlite"),
  ];
  return (await Promise.all(databasePaths.map(async (candidate) => (await exists(candidate) ? candidate : null)))).find(Boolean);
}

function compactDetail(value) {
  if (typeof value === "string") return value.slice(0, 12000);
  if (value == null) return "";
  try {
    return JSON.stringify(value).slice(0, 12000);
  } catch {
    return String(value).slice(0, 12000);
  }
}

export function parseCodexConversationLines(lines) {
  const messages = [];
  const details = [];
  const seenMessages = new Set();

  for (const line of lines) {
    let record;
    try {
      record = typeof line === "string" ? JSON.parse(line) : line;
    } catch {
      continue;
    }
    const payload = record?.payload || {};
    const createdAt = record?.timestamp || payload?.timestamp || null;
    if (record?.type === "event_msg" && ["user_message", "agent_message"].includes(payload.type)) {
      const role = payload.type === "user_message" ? "user" : "assistant";
      const content = String(payload.message || "").trim();
      const fingerprint = `${role}\u0000${content}\u0000${createdAt || ""}`;
      if (!content || seenMessages.has(fingerprint)) continue;
      seenMessages.add(fingerprint);
      messages.push({ id: `message-${messages.length + 1}`, role, content, createdAt });
      continue;
    }

    if (record?.type !== "response_item") continue;
    const detailTypes = new Set(["function_call", "function_call_output", "custom_tool_call", "custom_tool_call_output", "local_shell_call"]);
    if (!detailTypes.has(payload.type)) continue;
    const isOutput = payload.type.endsWith("_output");
    const title = payload.name || payload.tool_name || (isOutput ? "执行结果" : payload.type === "local_shell_call" ? "本机命令" : "工具调用");
    const content = compactDetail(payload.arguments ?? payload.input ?? payload.output ?? payload.content ?? payload.command);
    details.push({ id: `detail-${details.length + 1}`, kind: isOutput ? "output" : "tool", title, content, createdAt });
  }

  return { messages, details };
}

export function normalizeCodexThreadMetadata(rows) {
  return rows.map((row) => ({
    threadId: row.id,
    startedAt: row.created_at_ms ? new Date(row.created_at_ms).toISOString() : undefined,
    lastActivityAt: row.updated_at_ms ? new Date(row.updated_at_ms).toISOString() : undefined,
  }));
}

export async function discoverCodexThreadMetadata(threadIds) {
  const ids = [...new Set((threadIds || []).map(String).filter(Boolean))];
  if (!ids.length) return [];
  const databasePath = await findCodexDatabasePath();
  if (!databasePath) return [];
  const quotedIds = ids.map((id) => `'${id.replaceAll("'", "''")}'`).join(",");
  const sql = `
    SELECT id, created_at_ms, updated_at_ms
    FROM threads
    WHERE id IN (${quotedIds});
  `;
  const { stdout } = await execFileAsync("sqlite3", ["-json", databasePath, sql], { maxBuffer: 4 * 1024 * 1024 });
  return normalizeCodexThreadMetadata(JSON.parse(stdout || "[]"));
}

export async function readCodexConversation(threadId) {
  const databasePath = await findCodexDatabasePath();
  if (!databasePath) throw new Error("找不到本机 Codex 对话数据库");
  const escapedId = String(threadId || "").replaceAll("'", "''");
  const sql = `
    SELECT id, cwd, name, title, rollout_path, created_at_ms, updated_at_ms
    FROM threads
    WHERE id = '${escapedId}'
    LIMIT 1;
  `;
  const { stdout } = await execFileAsync("sqlite3", ["-json", databasePath, sql], { maxBuffer: 2 * 1024 * 1024 });
  const [row] = JSON.parse(stdout || "[]");
  if (!row) throw new Error("对应的 Codex 对话不存在");
  const codexRoot = path.resolve(os.homedir(), ".codex");
  const rolloutPath = path.resolve(row.rollout_path);
  if (!(rolloutPath === codexRoot || rolloutPath.startsWith(`${codexRoot}${path.sep}`))) throw new Error("对话记录路径无效");
  const source = await readFile(rolloutPath, "utf8");
  const timeline = parseCodexConversationLines(source.split(/\r?\n/).filter(Boolean));
  return {
    threadId: row.id,
    title: cleanTitle(row.name || row.title) || "Codex 对话",
    cwd: row.cwd,
    startedAt: row.created_at_ms ? new Date(row.created_at_ms).toISOString() : null,
    lastActivityAt: row.updated_at_ms ? new Date(row.updated_at_ms).toISOString() : null,
    ...timeline,
  };
}

export function normalizeCodexThreadCandidates({ projects, rows, existingSourceRefs = new Set() }) {
  const projectByPath = new Map(projects.filter((project) => project.enabled && project.path).map((project) => [project.path, project]));
  const candidates = [];

  for (const row of rows) {
    const project = projectByPath.get(row.cwd);
    const sourceRef = `codex-thread:${row.id}`;
    if (!project || existingSourceRefs.has(sourceRef)) continue;
    const title = cleanTitle(row.name || row.preview || row.first_user_message || row.title);
    if (!title) continue;
    const objective = String(row.first_user_message || row.preview || title).trim().slice(0, 4000);
    candidates.push({
      projectId: project.id,
      title,
      objective,
      context: `来自 Codex 左侧任务 ${row.id}`,
      inputs: "继续使用原 Codex 任务中的上下文和项目文件。",
      acceptance: "",
      status: "inbox",
      priority: "medium",
      tags: ["Codex任务"],
      source: "candidate",
      sourceRef,
      threadId: row.id,
      startedAt: row.created_at_ms ? new Date(row.created_at_ms).toISOString() : undefined,
      lastActivityAt: row.updated_at_ms ? new Date(row.updated_at_ms).toISOString() : undefined,
      actor: "codex",
    });
  }
  return candidates;
}

export async function discoverCodexThreadCandidates(projects, existingSourceRefs = new Set()) {
  const databasePath = await findCodexDatabasePath();
  if (!databasePath) return [];

  const sql = `
    SELECT id, cwd, name, title, preview, first_user_message, created_at_ms, updated_at_ms
    FROM threads
    WHERE archived = 0 AND preview != ''
    ORDER BY recency_at_ms DESC
    LIMIT 300;
  `;
  const { stdout } = await execFileAsync("sqlite3", ["-json", databasePath, sql], { maxBuffer: 10 * 1024 * 1024 });
  return normalizeCodexThreadCandidates({ projects, rows: JSON.parse(stdout || "[]"), existingSourceRefs });
}

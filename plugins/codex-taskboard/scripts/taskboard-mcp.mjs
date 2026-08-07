import readline from "node:readline";

const bridgeBase = process.env.CODEX_TASKBOARD_BRIDGE_URL || "http://127.0.0.1:4317";
const boardUrl = process.env.CODEX_TASKBOARD_URL || "http://localhost:3000/";

const tools = [
  {
    name: "taskboard_open",
    description: "返回本机 Codex 任务面板的网址和连接状态。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "taskboard_get_state",
    description: "读取任务面板中的项目、任务、设置和近期活动，可按状态或项目筛选。",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["inbox", "ready", "running", "review", "completed", "blocked"] },
        projectId: { type: "string" },
        includeCompleted: { type: "boolean", default: false },
        activityLimit: { type: "integer", minimum: 0, maximum: 50, default: 10 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "taskboard_discover_projects",
    description: "重新发现 Codex 左侧栏中的本机项目，保留已有接入选择。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "taskboard_set_project_enabled",
    description: "接入或暂停一个已发现项目。必须由用户明确选择。",
    inputSchema: {
      type: "object",
      required: ["projectId", "enabled"],
      properties: { projectId: { type: "string" }, enabled: { type: "boolean" } },
      additionalProperties: false,
    },
  },
  {
    name: "taskboard_create_task",
    description: "在任务面板创建任务；资料不完整时应使用 inbox 状态。",
    inputSchema: {
      type: "object",
      required: ["projectId", "title"],
      properties: {
        projectId: { type: "string" },
        title: { type: "string" },
        objective: { type: "string" },
        context: { type: "string" },
        inputs: { type: "string" },
        acceptance: { type: "string" },
        status: { type: "string", enum: ["inbox", "ready"] },
        priority: { type: "string", enum: ["urgent", "high", "medium", "low"] },
        tags: { type: "array", items: { type: "string" } },
      },
      additionalProperties: false,
    },
  },
  {
    name: "taskboard_update_task",
    description: "更新任务内容或状态。Codex 不能把任务标记为 completed。",
    inputSchema: {
      type: "object",
      required: ["taskId", "patch"],
      properties: {
        taskId: { type: "string" },
        patch: {
          type: "object",
          properties: {
            title: { type: "string" }, objective: { type: "string" }, context: { type: "string" },
            inputs: { type: "string" }, acceptance: { type: "string" },
            status: { type: "string", enum: ["inbox", "ready", "running", "review", "blocked"] },
            priority: { type: "string", enum: ["urgent", "high", "medium", "low"] },
            tags: { type: "array", items: { type: "string" } }, blockedReason: { type: "string" },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "taskboard_delete_task",
    description: "从看板删除一个非运行任务。只在用户明确要求时调用；不会删除原 Codex 对话。",
    inputSchema: {
      type: "object",
      required: ["taskId"],
      properties: { taskId: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "taskboard_clear_tasks",
    description: "批量清理待梳理或已阻塞任务。只在用户明确要求时调用；不会删除原 Codex 对话。",
    inputSchema: {
      type: "object",
      required: ["status"],
      properties: { status: { type: "string", enum: ["inbox", "blocked"] } },
      additionalProperties: false,
    },
  },
  {
    name: "taskboard_list_thread_candidates",
    description: "列出已接入项目中尚未导入的 Codex 对话，不会自动创建任务。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "taskboard_import_threads",
    description: "把用户明确选择的 Codex 对话导入为待梳理任务。不要批量猜测或自动选择。",
    inputSchema: {
      type: "object",
      required: ["threadIds"],
      properties: { threadIds: { type: "array", minItems: 1, items: { type: "string" } } },
      additionalProperties: false,
    },
  },
  {
    name: "taskboard_scan_candidates",
    description: "从已接入项目的上下文文件识别候选任务，候选项进入待梳理。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "taskboard_scan",
    description: "立即运行一次调度扫描，按并发限制推进处于 ready 的任务。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

async function request(path, { method = "GET", body } = {}) {
  let response;
  try {
    response = await fetch(`${bridgeBase}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new Error(`本机任务面板桥接未连接：${error.message}。请运行 codex-taskboard/scripts/start-local.sh`);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `任务面板请求失败（${response.status}）`);
  return payload;
}

function compactState(state, args) {
  const activityLimit = Number.isInteger(args.activityLimit) ? args.activityLimit : 10;
  const enabledProjectIds = new Set(state.projects.filter((project) => project.enabled).map((project) => project.id));
  const tasks = state.tasks.filter((task) => {
    if (args.status && task.status !== args.status) return false;
    if (args.projectId && task.projectId !== args.projectId) return false;
    if (!args.includeCompleted && !args.status && task.status === "completed") return false;
    return true;
  });
  return {
    boardUrl,
    settings: state.settings,
    projects: state.projects.map(({ id, name, path, kind, enabled, priority }) => ({ id, name, path, kind, enabled, priority })),
    summary: state.tasks.reduce((counts, task) => ({ ...counts, [task.status]: (counts[task.status] || 0) + 1 }), {}),
    tasks,
    recentActivity: state.activity.slice(0, activityLimit),
    enabledProjectCount: enabledProjectIds.size,
  };
}

async function callTool(name, args = {}) {
  switch (name) {
    case "taskboard_open": {
      const health = await request("/api/health");
      return { url: boardUrl, bridge: health };
    }
    case "taskboard_get_state": return compactState(await request("/api/state"), args);
    case "taskboard_discover_projects": return request("/api/projects/discover", { method: "POST" });
    case "taskboard_set_project_enabled": return request(`/api/projects/${encodeURIComponent(args.projectId)}`, { method: "PATCH", body: { enabled: args.enabled } });
    case "taskboard_create_task": return request("/api/tasks", { method: "POST", body: { ...args, actor: "codex", source: "codex" } });
    case "taskboard_update_task": return request(`/api/tasks/${encodeURIComponent(args.taskId)}`, { method: "PATCH", body: args.patch });
    case "taskboard_delete_task": return request(`/api/tasks/${encodeURIComponent(args.taskId)}`, { method: "DELETE" });
    case "taskboard_clear_tasks": return request(`/api/tasks?status=${encodeURIComponent(args.status)}`, { method: "DELETE" });
    case "taskboard_list_thread_candidates": return request("/api/threads/candidates");
    case "taskboard_import_threads": return request("/api/threads/import", { method: "POST", body: { threadIds: args.threadIds } });
    case "taskboard_scan_candidates": return request("/api/candidates/scan", { method: "POST" });
    case "taskboard_scan": return request("/api/scan", { method: "POST" });
    default: throw new Error(`未知工具：${name}`);
  }
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

async function handle(message) {
  if (!message || message.jsonrpc !== "2.0") return;
  if (message.method === "initialize") {
    return send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "codex-taskboard", version: "0.1.0" } } });
  }
  if (message.method === "tools/list") {
    return send({ jsonrpc: "2.0", id: message.id, result: { tools } });
  }
  if (message.method === "tools/call") {
    try {
      const result = await callTool(message.params?.name, message.params?.arguments || {});
      return send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
    } catch (error) {
      return send({ jsonrpc: "2.0", id: message.id, result: { isError: true, content: [{ type: "text", text: error.message || String(error) }] } });
    }
  }
  if (message.id !== undefined) send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } });
}

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", (line) => {
  if (!line.trim()) return;
  try { void handle(JSON.parse(line)); }
  catch (error) { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: error.message || "Parse error" } }); }
});

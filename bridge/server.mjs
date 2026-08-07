import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createStore } from "./store.mjs";
import { discoverCodexProjects } from "./projects.mjs";
import { createScheduler } from "./scheduler.mjs";
import { findProjectCandidates } from "./candidates.mjs";
import { runCodex } from "./codex-runner.mjs";
import { discoverCodexThreadCandidates, discoverCodexThreadMetadata, readCodexConversation } from "./threads.mjs";

const directory = path.dirname(fileURLToPath(import.meta.url));

function allowedOrigin(origin) {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return (url.hostname === "127.0.0.1" || url.hostname === "localhost") && ["http:", "https:"].includes(url.protocol);
  } catch {
    return false;
  }
}

function send(response, status, payload, origin) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...(origin ? { "access-control-allow-origin": origin, vary: "origin" } : {}),
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error("请求内容过大");
  }
  return body ? JSON.parse(body) : {};
}

export async function createBridgeServer({
  dataPath = path.join(directory, "data", "state.json"),
  discoverProjects = discoverCodexProjects,
  discoverThreads = discoverCodexThreadCandidates,
  discoverThreadMetadata = discoverCodexThreadMetadata,
  readConversation = readCodexConversation,
  runCodexTask,
  runner,
} = {}) {
  const store = await createStore(dataPath);
  const activeThreads = new Set();
  const codexRunner = runCodexTask || runner || runCodex;

  const executeTask = async (project, task, options) => {
    const lockKey = task.threadId || `task:${task.id}`;
    if (activeThreads.has(lockKey)) {
      const error = new Error("这条 Codex 对话正在执行，请等待当前回复完成");
      error.code = "THREAD_BUSY";
      throw error;
    }
    activeThreads.add(lockKey);
    try {
      return await codexRunner(project, task, options);
    } finally {
      activeThreads.delete(lockKey);
    }
  };

  let lastMetadataSyncAt = 0;
  const syncThreadMetadata = async (force = false) => {
    if (!force && Date.now() - lastMetadataSyncAt < 30_000) return;
    const threadIds = store.getState().tasks.map((task) => task.threadId).filter(Boolean);
    if (threadIds.length) await store.syncThreadMetadata(await discoverThreadMetadata(threadIds));
    lastMetadataSyncAt = Date.now();
  };

  const syncCandidates = async () => {
    const state = store.getState();
    const enabledProjects = state.projects.filter((project) => project.enabled);
    const existingKeys = new Set(state.tasks.filter((task) => task.sourceRef).map((task) => `${task.projectId}:${task.sourceRef}`));
    const created = [];

    for (const project of enabledProjects) {
      for (const candidate of await findProjectCandidates(project)) {
        const key = `${candidate.projectId}:${candidate.sourceRef}`;
        if (existingKeys.has(key)) continue;
        const task = await store.createTask({ ...candidate, actor: "codex" });
        created.push(task);
        existingKeys.add(key);
      }
    }
    return created;
  };

  const listThreadCandidates = async () => {
    const state = store.getState();
    const enabledProjects = state.projects.filter((project) => project.enabled);
    const existingThreadRefs = new Set(state.tasks.map((task) => task.sourceRef).filter((sourceRef) => sourceRef?.startsWith("codex-thread:")));
    const candidates = await discoverThreads(enabledProjects, existingThreadRefs);
    return candidates.filter((candidate) => !existingThreadRefs.has(candidate.sourceRef));
  };

  const scheduler = createScheduler(store, {
    runner: async (project, task) => {
      try {
        return await executeTask(project, task);
      } catch (error) {
        if (error.code === "THREAD_BUSY") return { ok: false, busy: true, summary: error.message, output: error.message };
        throw error;
      }
    },
    prepare: async () => {
      await syncCandidates();
      await syncThreadMetadata(true);
    },
  });

  const server = http.createServer(async (request, response) => {
    const origin = request.headers.origin;
    if (!allowedOrigin(origin)) return send(response, 403, { error: "拒绝非本机来源" });
    if (request.method === "OPTIONS") {
      response.writeHead(204, {
        "access-control-allow-origin": origin || "http://127.0.0.1",
        "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
        "access-control-allow-headers": "content-type",
      });
      return response.end();
    }

    const url = new URL(request.url || "/", "http://127.0.0.1");
    try {
      if (request.method === "GET" && url.pathname === "/api/health") {
        return send(response, 200, { ok: true, service: "codex-taskboard-bridge", version: 1 }, origin);
      }
      if (request.method === "GET" && url.pathname === "/api/state") {
        await syncThreadMetadata();
        return send(response, 200, store.getState(), origin);
      }
      if (request.method === "POST" && url.pathname === "/api/projects/discover") {
        const projects = await store.replaceDiscoveredProjects(await discoverProjects());
        return send(response, 200, { projects }, origin);
      }
      const projectMatch = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (request.method === "PATCH" && projectMatch) {
        const body = await readJson(request);
        const project = await store.setProjectEnabled(decodeURIComponent(projectMatch[1]), body.enabled);
        return send(response, 200, { project }, origin);
      }
      if (request.method === "POST" && url.pathname === "/api/tasks") {
        const task = await store.createTask(await readJson(request));
        return send(response, 201, { task }, origin);
      }
      if (request.method === "DELETE" && url.pathname === "/api/tasks") {
        const result = await store.deleteTasksByStatus(url.searchParams.get("status"), "user");
        return send(response, 200, result, origin);
      }
      if (request.method === "GET" && url.pathname === "/api/threads/candidates") {
        return send(response, 200, { candidates: await listThreadCandidates() }, origin);
      }
      if (request.method === "POST" && url.pathname === "/api/threads/import") {
        const body = await readJson(request);
        if (!Array.isArray(body.threadIds)) return send(response, 400, { error: "请选择要导入的 Codex 对话" }, origin);
        const selectedThreadIds = new Set(body.threadIds.map(String));
        const created = [];
        for (const candidate of await listThreadCandidates()) {
          if (!selectedThreadIds.has(candidate.threadId)) continue;
          created.push(await store.createTask({ ...candidate, actor: "user" }));
        }
        return send(response, 201, { created }, origin);
      }
      const conversationMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)\/conversation$/);
      if (request.method === "GET" && conversationMatch) {
        const taskId = decodeURIComponent(conversationMatch[1]);
        const task = store.getState().tasks.find((item) => item.id === taskId);
        if (!task) return send(response, 404, { error: "任务不存在" }, origin);
        if (!task.threadId) {
          return send(response, 200, { conversation: { threadId: null, title: task.title, startedAt: task.createdAt, lastActivityAt: task.updatedAt, messages: [], details: [] } }, origin);
        }
        const conversation = await readConversation(task.threadId);
        await store.bindThread(task.id, conversation);
        return send(response, 200, { conversation }, origin);
      }
      const messageMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)\/messages$/);
      if (request.method === "POST" && messageMatch) {
        const taskId = decodeURIComponent(messageMatch[1]);
        const task = store.getState().tasks.find((item) => item.id === taskId);
        if (!task) return send(response, 404, { error: "任务不存在" }, origin);
        const body = await readJson(request);
        const message = String(body.message || "").trim();
        if (!message) return send(response, 400, { error: "请输入要发送给 Codex 的内容" }, origin);
        const project = store.getState().projects.find((item) => item.id === task.projectId);
        if (!project) return send(response, 400, { error: "任务所属项目不存在" }, origin);
        const result = await executeTask(project, task, { prompt: message });
        const threadId = result.threadId || task.threadId;
        if (!threadId) return send(response, 400, { error: "Codex 没有返回可绑定的对话 ID" }, origin);
        await store.bindThread(task.id, { threadId });
        const conversation = await readConversation(threadId);
        await store.bindThread(task.id, conversation);
        return send(response, result.ok ? 200 : 400, { result, conversation }, origin);
      }
      const taskMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
      if (request.method === "PATCH" && taskMatch) {
        const task = await store.updateTask(decodeURIComponent(taskMatch[1]), await readJson(request), "user");
        return send(response, 200, { task }, origin);
      }
      if (request.method === "DELETE" && taskMatch) {
        const task = await store.deleteTask(decodeURIComponent(taskMatch[1]), "user");
        return send(response, 200, { task }, origin);
      }
      if (request.method === "PATCH" && url.pathname === "/api/settings") {
        const settings = await store.updateSettings(await readJson(request));
        scheduler.reschedule();
        return send(response, 200, { settings }, origin);
      }
      if (request.method === "POST" && url.pathname === "/api/scan") {
        return send(response, 200, await scheduler.scan(), origin);
      }
      if (request.method === "POST" && url.pathname === "/api/candidates/scan") {
        const created = await syncCandidates();
        return send(response, 200, { created }, origin);
      }
      return send(response, 404, { error: "接口不存在" }, origin);
    } catch (error) {
      const status = error.code === "NOT_FOUND" ? 404 : ["THREAD_BUSY", "TASK_RUNNING"].includes(error.code) ? 409 : 400;
      return send(response, status, { error: error.message || "请求失败" }, origin);
    }
  });

  return {
    server,
    store,
    scheduler,
    close: () => {
      scheduler.stop();
      if (server.listening) server.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bridge = await createBridgeServer();
  const port = Number(process.env.CODEX_TASKBOARD_PORT || 4317);
  bridge.server.listen(port, "127.0.0.1", async () => {
    try {
      await bridge.store.replaceDiscoveredProjects(await discoverCodexProjects());
    } catch {
      // The UI still supports manual refresh if discovery fails at boot.
    }
    console.log(`Codex Taskboard bridge: http://127.0.0.1:${port}`);
  });
}

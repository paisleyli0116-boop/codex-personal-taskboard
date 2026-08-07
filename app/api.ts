import type { BoardState, Conversation, Settings, Task, TaskStatus, ThreadImportCandidate } from "./types";

const BRIDGE_URL = process.env.NEXT_PUBLIC_CODEX_TASKBOARD_BRIDGE_URL || "http://127.0.0.1:4317";

async function request<T>(pathname: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BRIDGE_URL}${pathname}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "请求失败");
  return payload;
}

export const bridgeApi = {
  health: () => request<{ ok: boolean }>("/api/health"),
  state: () => request<BoardState>("/api/state"),
  discoverProjects: () => request<{ projects: BoardState["projects"] }>("/api/projects/discover", { method: "POST" }),
  setProjectEnabled: (id: string, enabled: boolean) => request(`/api/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  createTask: (task: Partial<Task>) => request<{ task: Task }>("/api/tasks", { method: "POST", body: JSON.stringify(task) }),
  updateTask: (id: string, patch: Partial<Task>) => request<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteTask: (id: string) => request<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  clearTasks: (status: Extract<TaskStatus, "inbox" | "blocked">) => request<{ removed: number; taskIds: string[] }>(`/api/tasks?status=${encodeURIComponent(status)}`, { method: "DELETE" }),
  threadCandidates: () => request<{ candidates: ThreadImportCandidate[] }>("/api/threads/candidates"),
  importThreads: (threadIds: string[]) => request<{ created: Task[] }>("/api/threads/import", { method: "POST", body: JSON.stringify({ threadIds }) }),
  conversation: (id: string) => request<{ conversation: Conversation }>(`/api/tasks/${encodeURIComponent(id)}/conversation`),
  sendMessage: (id: string, message: string) => request<{ conversation: Conversation; result: { ok: boolean; summary: string; threadId?: string } }>(`/api/tasks/${encodeURIComponent(id)}/messages`, { method: "POST", body: JSON.stringify({ message }) }),
  updateSettings: (settings: Partial<Settings>) => request("/api/settings", { method: "PATCH", body: JSON.stringify(settings) }),
  scan: () => request<{ planned: string[]; executionEnabled: boolean }>("/api/scan", { method: "POST" }),
  scanCandidates: () => request<{ created: Task[] }>("/api/candidates/scan", { method: "POST" }),
};

export type TaskStatus = "inbox" | "ready" | "running" | "review" | "completed" | "blocked";
export type TaskPriority = "urgent" | "high" | "medium" | "low";
export type TaskActor = "user" | "codex" | "system";

export interface Project {
  id: string;
  name: string;
  path?: string;
  kind: "local" | "chatgpt";
  isGit: boolean;
  enabled: boolean;
  priority: number;
  lastDiscoveredAt?: string;
}

export interface Task {
  id: string;
  number: number;
  projectId: string;
  title: string;
  objective: string;
  context: string;
  inputs: string;
  acceptance: string;
  status: TaskStatus;
  priority: TaskPriority;
  tags: string[];
  source: "manual" | "candidate" | "codex";
  sourceRef?: string;
  threadId?: string;
  startedAt?: string;
  lastActivityAt?: string;
  blockedReason?: string;
  resultSummary?: string;
  runId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Run {
  id: string;
  taskId: string;
  projectId: string;
  status: "running" | "succeeded" | "failed";
  summary?: string;
  output?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface Activity {
  id: string;
  taskId?: string;
  projectId?: string;
  actor: TaskActor;
  action: string;
  detail: string;
  createdAt: string;
}

export interface Settings {
  scanIntervalMinutes: number;
  maxConcurrency: number;
  autoExecution: boolean;
  lastScanAt: string | null;
}

export interface BoardState {
  projects: Project[];
  tasks: Task[];
  runs: Run[];
  activity: Activity[];
  settings: Settings;
}

export interface ThreadImportCandidate {
  projectId: string;
  title: string;
  objective: string;
  context: string;
  inputs: string;
  acceptance: string;
  status: "inbox";
  priority: TaskPriority;
  tags: string[];
  source: "candidate";
  sourceRef: string;
  threadId: string;
  startedAt?: string;
  lastActivityAt?: string;
}

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string | null;
}

export interface ConversationDetail {
  id: string;
  kind: "tool" | "output";
  title: string;
  content: string;
  createdAt: string | null;
}

export interface Conversation {
  threadId: string | null;
  title: string;
  cwd?: string;
  startedAt: string | null;
  lastActivityAt: string | null;
  messages: ConversationMessage[];
  details: ConversationDetail[];
}

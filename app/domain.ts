import type { Task, TaskActor, TaskStatus } from "./types.ts";

const allowedTransitions: Record<TaskStatus, TaskStatus[]> = {
  inbox: ["ready", "blocked"],
  ready: ["inbox", "running", "blocked"],
  running: ["review", "blocked", "ready"],
  review: ["ready", "completed", "blocked"],
  completed: ["review"],
  blocked: ["inbox", "ready"],
};

const priorityOrder = { urgent: 0, high: 1, medium: 2, low: 3 } as const;
const statusLabels: Record<TaskStatus, string> = {
  inbox: "待梳理",
  ready: "可执行",
  running: "进行中",
  review: "待审核",
  completed: "已完成",
  blocked: "阻塞 / 暂停",
};

export type ExecutionField = "objective" | "inputs" | "acceptance";

export function isTaskExecutable(task: Task) {
  return Boolean(task.objective.trim() && task.inputs.trim() && task.acceptance.trim());
}

export function canTransitionTask(task: Task, next: TaskStatus, actor: TaskActor) {
  if (next === "completed" && actor !== "user") {
    return { ok: false as const, reason: "只有你可以确认任务完成" };
  }
  if (next === "ready" && !isTaskExecutable(task)) {
    return { ok: false as const, reason: "请先补全目标、输入和完成标准" };
  }
  if (!allowedTransitions[task.status].includes(next)) {
    return { ok: false as const, reason: `不能从${task.status}直接进入${next}` };
  }
  return { ok: true as const };
}

export function getMissingExecutionFields(task: Task): ExecutionField[] {
  const fields: ExecutionField[] = ["objective", "inputs", "acceptance"];
  return fields.filter((field) => !task[field].trim());
}

export function canUserDragTask(task: Task, next: TaskStatus) {
  if (task.status === "running" || next === "running") {
    return { ok: false as const, reason: "进行中状态由 Codex 执行流程管理" };
  }
  if (task.status === next) {
    return { ok: false as const, reason: `任务已在${statusLabels[next]}列` };
  }
  return canTransitionTask(task, next, "user");
}

export function planUserTaskDrop(task: Task, next: TaskStatus) {
  const transition = canUserDragTask(task, next);
  if (!transition.ok) {
    const missingFields = getMissingExecutionFields(task);
    if (next === "ready" && transition.reason === "请先补全目标、输入和完成标准" && missingFields.length) {
      return { kind: "complete-details" as const, missingFields };
    }
    return { kind: "reject" as const, reason: transition.reason };
  }
  return { kind: "move" as const };
}

export function selectRunnableTasks(readyTasks: Task[], runningTasks: Task[], maxConcurrency: number) {
  const availableSlots = Math.max(0, maxConcurrency - runningTasks.length);
  const busyProjects = new Set(runningTasks.map((task) => task.projectId));
  return readyTasks
    .filter((task) => task.status === "ready" && isTaskExecutable(task) && !busyProjects.has(task.projectId))
    .sort((a, b) => {
      const priorityDifference = priorityOrder[a.priority] - priorityOrder[b.priority];
      return priorityDifference || a.createdAt.localeCompare(b.createdAt);
    })
    .filter((task, index, tasks) => tasks.findIndex((candidate) => candidate.projectId === task.projectId) === index)
    .slice(0, availableSlots);
}

export function formatTaskStartedAt(task: Pick<Task, "startedAt" | "createdAt">) {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(task.startedAt || task.createdAt));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || "";
  return `开始 ${value("month")}月${value("day")}日 ${value("hour")}:${value("minute")}`;
}

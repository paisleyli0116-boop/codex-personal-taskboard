import assert from "node:assert/strict";
import test from "node:test";

import { canTransitionTask, formatTaskStartedAt, getMissingExecutionFields, planUserTaskDrop, selectRunnableTasks } from "../app/domain.ts";
import type { Task } from "../app/types.ts";

const baseTask: Task = {
  id: "task-1",
  number: 1,
  projectId: "project-a",
  title: "完成第一版看板",
  objective: "让全部任务可视化",
  context: "个人项目管理",
  inputs: "已确认需求",
  acceptance: "能够创建、调度并审核任务",
  status: "ready",
  priority: "high",
  tags: ["产品"],
  source: "manual",
  createdAt: "2026-08-05T00:00:00.000Z",
  updatedAt: "2026-08-05T00:00:00.000Z",
};

test("只有用户可以把任务标记为已完成", () => {
  assert.deepEqual(canTransitionTask(baseTask, "completed", "codex"), {
    ok: false,
    reason: "只有你可以确认任务完成",
  });
  assert.equal(canTransitionTask({ ...baseTask, status: "review" }, "completed", "user").ok, true);
});

test("缺少目标、输入或完成标准的任务不能进入可执行", () => {
  const incomplete = { ...baseTask, status: "inbox" as const, acceptance: "" };
  assert.deepEqual(canTransitionTask(incomplete, "ready", "user"), {
    ok: false,
    reason: "请先补全目标、输入和完成标准",
  });
});

test("调度选择遵守总并发和同项目单任务限制", () => {
  const tasks: Task[] = [
    baseTask,
    { ...baseTask, id: "task-2", number: 2, title: "同项目次要任务", priority: "medium" },
    { ...baseTask, id: "task-3", number: 3, projectId: "project-b", title: "另一个项目", priority: "urgent" },
    { ...baseTask, id: "task-4", number: 4, projectId: "project-c", title: "第三个项目", priority: "low" },
  ];

  const selected = selectRunnableTasks(tasks, [], 3);
  assert.deepEqual(selected.map((task) => task.id), ["task-3", "task-1", "task-4"]);
});

test("已有进行中任务占用项目和总并发名额", () => {
  const tasks: Task[] = [
    baseTask,
    { ...baseTask, id: "task-2", number: 2, projectId: "project-b", title: "可领取任务" },
    { ...baseTask, id: "task-3", number: 3, projectId: "project-c", title: "超出名额" },
  ];
  const running = [{ ...baseTask, id: "running-1", projectId: "project-a", status: "running" as const }];

  const selected = selectRunnableTasks(tasks, running, 2);
  assert.deepEqual(selected.map((task) => task.id), ["task-2"]);
});

test("任务卡按中国时区展示原 Codex 对话开始时间", () => {
  assert.equal(formatTaskStartedAt({ ...baseTask, startedAt: "2026-08-05T08:30:00.000Z" }), "开始 8月5日 16:30");
  assert.equal(formatTaskStartedAt(baseTask), "开始 8月5日 08:00");
});

test("拖入可执行前会逐项识别缺失资料", () => {
  const incomplete = { ...baseTask, status: "inbox" as const, objective: "", inputs: "已有资料", acceptance: "" };

  assert.deepEqual(getMissingExecutionFields(incomplete), ["objective", "acceptance"]);
});

test("资料完整的待梳理任务可以直接拖入可执行", () => {
  const task = { ...baseTask, status: "inbox" as const };

  assert.deepEqual(planUserTaskDrop(task, "ready"), { kind: "move" });
});

test("资料不完整的任务拖入可执行时进入补齐流程", () => {
  const task = { ...baseTask, status: "inbox" as const, inputs: "", acceptance: "" };

  assert.deepEqual(planUserTaskDrop(task, "ready"), {
    kind: "complete-details",
    missingFields: ["inputs", "acceptance"],
  });
});

test("用户可以把待审核任务拖入已完成", () => {
  const task = { ...baseTask, status: "review" as const };

  assert.deepEqual(planUserTaskDrop(task, "completed"), { kind: "move" });
});

test("拖拽不能移入或移出进行中", () => {
  assert.deepEqual(planUserTaskDrop({ ...baseTask, status: "ready" }, "running"), {
    kind: "reject",
    reason: "进行中状态由 Codex 执行流程管理",
  });
  assert.deepEqual(planUserTaskDrop({ ...baseTask, status: "running" }, "review"), {
    kind: "reject",
    reason: "进行中状态由 Codex 执行流程管理",
  });
});

test("拖回当前列不会触发状态更新", () => {
  assert.deepEqual(planUserTaskDrop(baseTask, "ready"), {
    kind: "reject",
    reason: "任务已在可执行列",
  });
});

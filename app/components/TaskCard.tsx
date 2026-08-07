import { useRef } from "react";
import type { DragEvent } from "react";
import type { Project, Task } from "../types";
import { formatTaskStartedAt } from "../domain";

const priorityLabel = { urgent: "紧急", high: "高", medium: "中", low: "低" } as const;

export default function TaskCard({ task, project, dragEnabled, isDragging, onOpen, onDragStart, onDragEnd }: {
  task: Task;
  project?: Project;
  dragEnabled: boolean;
  isDragging: boolean;
  onOpen: () => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
}) {
  const suppressClick = useRef(false);

  return (
    <button
      className={`task-card${isDragging ? " is-dragging" : ""}`}
      type="button"
      draggable={dragEnabled}
      onClick={() => {
        if (!suppressClick.current) onOpen();
      }}
      onDragStart={(event) => {
        suppressClick.current = true;
        onDragStart(event);
      }}
      onDragEnd={() => {
        onDragEnd();
        window.setTimeout(() => { suppressClick.current = false; }, 0);
      }}
      aria-label={`打开任务 AL-${task.number} ${task.title}`}
      title={dragEnabled ? "拖动卡片可修改任务状态；点击查看任务对话" : undefined}
    >
      <div className="task-card-topline">
        <span className="task-number">AL-{task.number}</span>
        <span className={`priority-dot priority-${task.priority}`} title={`${priorityLabel[task.priority]}优先级`} />
      </div>
      <strong>{task.title}</strong>
      {task.blockedReason ? <p className="blocked-copy">{task.blockedReason}</p> : null}
      <div className="task-meta">
        <span className="project-chip">{project?.name || "未归属"}</span>
        {task.tags.slice(0, 2).map((tag) => <span key={tag}>{tag}</span>)}
        <span className="priority-label">{priorityLabel[task.priority]}</span>
      </div>
      <div className="task-start-time"><span aria-hidden="true">◷</span>{formatTaskStartedAt(task)}</div>
    </button>
  );
}

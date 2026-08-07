"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DragEvent } from "react";
import { bridgeApi } from "../api";
import { planUserTaskDrop } from "../domain";
import type { ExecutionField } from "../domain";
import type { BoardState, Conversation, Task, TaskStatus, ThreadImportCandidate } from "../types";
import ProjectPicker from "./ProjectPicker";
import TaskCard from "./TaskCard";
import TaskDrawer from "./TaskDrawer";
import ThreadImporter from "./ThreadImporter";

const columns: { id: TaskStatus; label: string; hint: string }[] = [
  { id: "inbox", label: "待梳理", hint: "信息尚未完整，Codex 不执行" },
  { id: "ready", label: "可执行", hint: "等待下一轮自动扫描" },
  { id: "running", label: "进行中", hint: "Codex 正在推进" },
  { id: "review", label: "待审核", hint: "结果等待你的判断" },
  { id: "completed", label: "已完成", hint: "只有你能确认完成" },
  { id: "blocked", label: "阻塞 / 暂停", hint: "需要补充条件或人工处理" },
];

const initialState: BoardState = {
  projects: [],
  tasks: [],
  runs: [],
  activity: [],
  settings: { scanIntervalMinutes: 60, maxConcurrency: 3, autoExecution: true, lastScanAt: null },
};

function formatTime(value: string | null) {
  if (!value) return "尚未扫描";
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export default function TaskboardApp() {
  const [state, setState] = useState(initialState);
  const [connection, setConnection] = useState<"checking" | "online" | "offline">("checking");
  const [selectedProject, setSelectedProject] = useState("all");
  const [search, setSearch] = useState("");
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [threadImporterOpen, setThreadImporterOpen] = useState(false);
  const [threadCandidates, setThreadCandidates] = useState<ThreadImportCandidate[]>([]);
  const [threadCandidatesLoading, setThreadCandidatesLoading] = useState(false);
  const [threadImportError, setThreadImportError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragTargetStatus, setDragTargetStatus] = useState<TaskStatus | null>(null);
  const [pendingTransition, setPendingTransition] = useState<{ taskId: string; status: TaskStatus; missingFields: ExecutionField[] } | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const next = await bridgeApi.state();
      setState(next);
      setConnection("online");
      return next;
    } catch {
      setConnection("offline");
      return null;
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const next = await refresh();
      if (next && !next.projects.length) {
        await bridgeApi.discoverProjects();
        await refresh();
      }
    })();
    const timer = window.setInterval(refresh, 10_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const enabledProjects = state.projects.filter((project) => project.enabled);
  const projectMap = useMemo(() => new Map(state.projects.map((project) => [project.id, project])), [state.projects]);
  const visibleTasks = useMemo(() => state.tasks.filter((task) => {
    if (selectedProject !== "all" && task.projectId !== selectedProject) return false;
    if (!search.trim()) return true;
    const haystack = `${task.title} ${task.objective} ${task.tags.join(" ")} ${projectMap.get(task.projectId)?.name || ""}`.toLowerCase();
    return haystack.includes(search.trim().toLowerCase());
  }), [projectMap, search, selectedProject, state.tasks]);

  const runAction = async (label: string, action: () => Promise<unknown>, success: string) => {
    setBusy(label);
    setNotice("");
    try {
      await action();
      await refresh();
      setNotice(success);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setBusy("");
    }
  };

  const saveTask = async (draft: Partial<Task> & { title: string; projectId: string }) => {
    if (activeTask) {
      const transition = pendingTransition?.taskId === activeTask.id ? pendingTransition : null;
      await bridgeApi.updateTask(activeTask.id, transition ? { ...draft, status: transition.status } : draft);
      if (transition) setNotice("资料已补齐，任务已移至可执行");
    }
    else await bridgeApi.createTask(draft);
    await refresh();
    setPendingTransition(null);
  };

  const loadConversation = useCallback(async (taskId: string): Promise<Conversation> => {
    const payload = await bridgeApi.conversation(taskId);
    return payload.conversation;
  }, []);

  const sendMessage = useCallback(async (taskId: string, message: string): Promise<Conversation> => {
    const payload = await bridgeApi.sendMessage(taskId, message);
    await refresh();
    return payload.conversation;
  }, [refresh]);

  const deleteTask = async (taskId: string) => {
    await bridgeApi.deleteTask(taskId);
    await refresh();
    setNotice("任务已从看板删除，原 Codex 对话未受影响");
  };

  const clearColumn = async (status: Extract<TaskStatus, "inbox" | "blocked">, count: number) => {
    if (!count) return;
    const label = status === "inbox" ? "待梳理" : "阻塞 / 暂停";
    if (!window.confirm(`确认清理${label}中的 ${count} 项任务吗？\n\n只删除看板记录，原 Codex 对话不会被删除。`)) return;
    await runAction(`清理${label}`, () => bridgeApi.clearTasks(status), `已清理${label}任务 ${count} 项，原 Codex 对话未受影响`);
  };

  const openThreadImporter = async () => {
    setThreadImporterOpen(true);
    setThreadCandidates([]);
    setThreadImportError("");
    setThreadCandidatesLoading(true);
    try {
      const payload = await bridgeApi.threadCandidates();
      setThreadCandidates(payload.candidates);
    } catch (cause) {
      setThreadImportError(cause instanceof Error ? cause.message : "读取 Codex 对话失败");
    } finally {
      setThreadCandidatesLoading(false);
    }
  };

  const importThreads = async (threadIds: string[]) => {
    setThreadImportError("");
    try {
      const payload = await bridgeApi.importThreads(threadIds);
      await refresh();
      setNotice(`已导入 ${payload.created.length} 条 Codex 对话为任务`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "导入失败";
      setThreadImportError(message);
      throw cause;
    }
  };

  const openNewTask = () => {
    setPendingTransition(null);
    setActiveTask(null);
    setDrawerOpen(true);
  };

  const openTask = (task: Task) => {
    setPendingTransition(null);
    setActiveTask(task);
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setPendingTransition(null);
  };

  const resetDrag = () => {
    setDraggedTaskId(null);
    setDragTargetStatus(null);
  };

  const startTaskDrag = (task: Task, event: DragEvent<HTMLButtonElement>) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", task.id);
    setNotice("");
    setDraggedTaskId(task.id);
  };

  const dragTaskOverColumn = (status: TaskStatus, event: DragEvent<HTMLElement>) => {
    const task = state.tasks.find((candidate) => candidate.id === draggedTaskId);
    if (!task || planUserTaskDrop(task, status).kind === "reject") {
      setDragTargetStatus(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragTargetStatus(status);
  };

  const dropTaskInColumn = (status: TaskStatus, event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    const task = state.tasks.find((candidate) => candidate.id === draggedTaskId);
    resetDrag();
    if (!task) return;
    const plan = planUserTaskDrop(task, status);
    if (plan.kind === "reject") {
      setNotice(plan.reason);
      return;
    }
    if (plan.kind === "complete-details") {
      setActiveTask(task);
      setPendingTransition({ taskId: task.id, status, missingFields: plan.missingFields });
      setDrawerOpen(true);
      return;
    }
    const targetLabel = columns.find((column) => column.id === status)?.label || status;
    void runAction("移动任务", () => bridgeApi.updateTask(task.id, { status }), `任务已移至${targetLabel}`);
  };

  return (
    <main className="taskboard-shell">
      <aside className="sidebar">
        <div className="brand-row">
          <span className="brand-mark">C</span>
          <div><strong>Codex</strong><small>个人执行中枢</small></div>
        </div>
        <button className="new-task-button" type="button" onClick={openNewTask} disabled={connection !== "online"}>＋ 新建任务</button>
        <nav className="side-nav" aria-label="主要导航">
          <button className="active" type="button"><span>▦</span>任务面板</button>
          <button type="button" onClick={() => setProjectPickerOpen(true)}><span>◫</span>项目接入 <b>{connection === "checking" ? "…" : enabledProjects.length}</b></button>
          <button type="button" onClick={() => setSelectedProject("all")}><span>◷</span>执行记录 <b>{connection === "checking" ? "…" : state.runs.length}</b></button>
        </nav>
        <div className="sidebar-section">
          <div className="section-label"><span>已接入项目</span><button type="button" onClick={() => setProjectPickerOpen(true)}>＋</button></div>
          <button className={selectedProject === "all" ? "project-link selected" : "project-link"} type="button" onClick={() => setSelectedProject("all")}><span className="folder-icon">⌂</span>全部项目<small>{connection === "checking" ? "…" : state.tasks.length}</small></button>
          {enabledProjects.map((project) => (
            <button className={selectedProject === project.id ? "project-link selected" : "project-link"} type="button" key={project.id} onClick={() => setSelectedProject(project.id)}>
              <span className="folder-icon">▱</span><span className="truncate">{project.name}</span><small>{state.tasks.filter((task) => task.projectId === project.id).length}</small>
            </button>
          ))}
          {!enabledProjects.length ? <button className="add-project-card" type="button" onClick={() => setProjectPickerOpen(true)}>选择要管理的 Codex 项目</button> : null}
        </div>
        <div className="sidebar-bottom">
          <div className={`connection-card ${connection}`}>
            <span className="status-light" />
            <div><strong>{connection === "online" ? "本机桥接已连接" : connection === "checking" ? "正在连接" : "本机桥接未启动"}</strong><small>{connection === "online" ? "项目数据仅保存在本机" : "启动后才能保存和自动执行"}</small></div>
          </div>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <span className="eyebrow">个人项目管理</span>
            <h1>任务面板</h1>
          </div>
          <div className="topbar-actions">
            <label className="search-box"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索任务、项目或标签" /></label>
            <button className="secondary-button import-thread-button" type="button" disabled={Boolean(busy) || connection !== "online"} onClick={() => void openThreadImporter()}>导入 Codex 对话</button>
            <button className="secondary-button" type="button" disabled={Boolean(busy) || connection !== "online"} onClick={() => runAction("候选扫描", () => bridgeApi.scanCandidates(), "项目资料扫描完成，候选事项已进入待梳理")}>{busy === "候选扫描" ? "识别中…" : "识别未完成事项"}</button>
            <button className="scan-button" type="button" disabled={Boolean(busy) || connection !== "online"} onClick={() => runAction("立即扫描", () => bridgeApi.scan(), "扫描完成，符合条件的任务已被领取")}>{busy === "立即扫描" ? "扫描中…" : "▶ 立即扫描"}</button>
          </div>
        </header>

        <section className="control-strip" aria-label="自动调度设置">
          <div className="automation-status"><span className="pulse-dot" /><div><strong>{connection === "checking" ? "正在载入调度设置" : `自动调度已${state.settings.autoExecution ? "开启" : "关闭"}`}</strong><small>{connection === "checking" ? "连接本机任务数据中" : `上次扫描：${formatTime(state.settings.lastScanAt)}`}</small></div></div>
          <label>扫描间隔<select value={state.settings.scanIntervalMinutes} disabled={connection !== "online"} onChange={(event) => runAction("设置", () => bridgeApi.updateSettings({ scanIntervalMinutes: Number(event.target.value) }), "扫描间隔已更新")}><option value="15">15分钟</option><option value="30">30分钟</option><option value="60">1小时</option><option value="180">3小时</option><option value="360">6小时</option></select></label>
          <label>最大并发<select value={state.settings.maxConcurrency} disabled={connection !== "online"} onChange={(event) => runAction("设置", () => bridgeApi.updateSettings({ maxConcurrency: Number(event.target.value) }), "并发上限已更新")}>{[1, 2, 3, 4, 5, 6].map((value) => <option value={value} key={value}>{value}个任务</option>)}</select></label>
          <label className="switch-row"><input type="checkbox" checked={state.settings.autoExecution} disabled={connection !== "online"} onChange={(event) => runAction("设置", () => bridgeApi.updateSettings({ autoExecution: event.target.checked }), event.target.checked ? "自动执行已开启" : "自动执行已暂停")} /><span className="switch" />允许 Codex 自动执行</label>
          <button className="project-picker-button" type="button" onClick={() => setProjectPickerOpen(true)}>管理接入项目</button>
        </section>

        {notice ? <div className="notice-bar" role="status">{notice}<button type="button" onClick={() => setNotice("")}>×</button></div> : null}
        {connection === "offline" ? <div className="offline-banner"><strong>任务面板界面已经就绪，但本机桥接尚未启动。</strong><span>运行项目内的启动脚本后，这里会自动连接真实 Codex 项目。</span></div> : null}

        {connection === "checking" ? (
          <section className="board-loading" aria-label="任务数据载入状态" aria-live="polite">
            <span className="loading-spinner" />
            <strong>正在载入任务数据</strong>
            <p>正在连接本机任务面板。待梳理、可执行、进行中、待审核、已完成及阻塞任务将在连接后显示。</p>
          </section>
        ) : <section className="board" aria-label="任务看板">
          {columns.map((column) => {
            const tasks = visibleTasks.filter((task) => task.status === column.id);
            const draggedTask = state.tasks.find((task) => task.id === draggedTaskId);
            const canAcceptDrop = Boolean(draggedTask && planUserTaskDrop(draggedTask, column.id).kind !== "reject");
            return (
              <section
                className={`board-column column-${column.id}${canAcceptDrop ? " can-accept-drop" : ""}${dragTargetStatus === column.id ? " is-drop-target" : ""}`}
                key={column.id}
                onDragOver={(event) => dragTaskOverColumn(column.id, event)}
                onDragLeave={(event) => {
                  const nextTarget = event.relatedTarget;
                  if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setDragTargetStatus(null);
                }}
                onDrop={(event) => dropTaskInColumn(column.id, event)}
              >
                <header>
                  <div><span className="column-dot" /><strong>{column.label}</strong><b>{tasks.length}</b></div>
                  <div className="column-actions">
                    {(column.id === "inbox" || column.id === "blocked") && tasks.length ? <button className="clear-column-button" type="button" disabled={Boolean(busy)} onClick={() => void clearColumn(column.id, tasks.length)}>清理</button> : null}
                    <button type="button" aria-label={`在${column.label}中新建任务`} onClick={openNewTask}>＋</button>
                  </div>
                </header>
                <p className="column-hint">{column.hint}</p>
                <div className="card-stack">
                  {dragTargetStatus === column.id ? <div className="drop-indicator">{column.id === "ready" && draggedTask && planUserTaskDrop(draggedTask, column.id).kind === "complete-details" ? "放到这里，补齐后进入可执行" : `放到这里，移至${column.label}`}</div> : null}
                  {tasks.map((task) => <TaskCard task={task} project={projectMap.get(task.projectId)} dragEnabled={connection === "online" && !busy && task.status !== "running"} isDragging={draggedTaskId === task.id} onOpen={() => openTask(task)} onDragStart={(event) => startTaskDrag(task, event)} onDragEnd={resetDrag} key={task.id} />)}
                  {!tasks.length ? <button className="empty-column" type="button" onClick={column.id === "inbox" ? openNewTask : undefined}><span>{column.id === "inbox" ? "＋" : "·"}</span>{column.id === "inbox" ? "添加第一项任务" : "暂无任务"}</button> : null}
                </div>
              </section>
            );
          })}
        </section>}
      </section>

      {projectPickerOpen ? <ProjectPicker projects={state.projects} onClose={() => setProjectPickerOpen(false)} onRefresh={() => runAction("刷新项目", () => bridgeApi.discoverProjects(), "项目清单已刷新")} onToggle={(id, enabled) => runAction("项目设置", () => bridgeApi.setProjectEnabled(id, enabled), enabled ? "项目已接入" : "项目已暂停扫描")} /> : null}
      {threadImporterOpen ? <ThreadImporter candidates={threadCandidates} projects={state.projects} loading={threadCandidatesLoading} error={threadImportError} onImport={importThreads} onClose={() => setThreadImporterOpen(false)} /> : null}
      {drawerOpen ? <TaskDrawer key={`${activeTask?.id || "new-task"}-${pendingTransition?.status || "normal"}`} task={activeTask} projects={enabledProjects.length ? enabledProjects : state.projects} initialTab={pendingTransition ? "settings" : undefined} requiredFields={pendingTransition?.missingFields} pendingStatus={pendingTransition?.status} onSave={saveTask} onDelete={deleteTask} onLoadConversation={loadConversation} onSendMessage={sendMessage} onClose={closeDrawer} /> : null}
    </main>
  );
}

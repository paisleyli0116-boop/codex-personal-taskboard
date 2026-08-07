import { useEffect, useMemo, useRef, useState } from "react";
import { formatTaskStartedAt } from "../domain";
import type { ExecutionField } from "../domain";
import type { Conversation, ConversationDetail, ConversationMessage, Project, Task, TaskPriority, TaskStatus } from "../types";

const statuses: { value: TaskStatus; label: string }[] = [
  { value: "inbox", label: "待梳理" },
  { value: "ready", label: "可执行" },
  { value: "running", label: "进行中" },
  { value: "review", label: "待审核" },
  { value: "completed", label: "已完成" },
  { value: "blocked", label: "阻塞/暂停" },
];

const statusLabels = Object.fromEntries(statuses.map((status) => [status.value, status.label])) as Record<TaskStatus, string>;
const executionFieldLabels: Record<ExecutionField, string> = { objective: "目标", inputs: "可用输入", acceptance: "完成标准" };
type Draft = Partial<Task> & { title: string; projectId: string };
type TimelineItem = ({ type: "message" } & ConversationMessage) | ({ type: "detail" } & ConversationDetail);

function formatMessageTime(value: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

export default function TaskDrawer({ task, projects, initialTab, requiredFields = [], pendingStatus, onSave, onDelete, onLoadConversation, onSendMessage, onClose }: {
  task: Task | null;
  projects: Project[];
  initialTab?: "conversation" | "settings";
  requiredFields?: ExecutionField[];
  pendingStatus?: TaskStatus;
  onSave: (draft: Draft) => Promise<void>;
  onDelete: (taskId: string) => Promise<void>;
  onLoadConversation: (taskId: string) => Promise<Conversation>;
  onSendMessage: (taskId: string, message: string) => Promise<Conversation>;
  onClose: () => void;
}) {
  const defaultProjectId = projects[0]?.id || "";
  const [draft, setDraft] = useState<Draft>(task ? { ...task, ...(pendingStatus ? { status: pendingStatus } : {}) } : { title: "", projectId: defaultProjectId, status: "inbox", priority: "medium", tags: [] });
  const [activeTab, setActiveTab] = useState<"conversation" | "settings">(initialTab || (task ? "conversation" : "settings"));
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [conversationError, setConversationError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(Boolean(task));
  const [sending, setSending] = useState(false);
  const loadStarted = useRef(false);
  const threadEnd = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!task || activeTab !== "conversation" || loadStarted.current) return;
    loadStarted.current = true;
    void onLoadConversation(task.id)
      .then(setConversation)
      .catch((cause) => setConversationError(cause instanceof Error ? cause.message : "对话读取失败"))
      .finally(() => setLoadingConversation(false));
  }, [activeTab, onLoadConversation, task]);

  const timeline = useMemo<TimelineItem[]>(() => {
    if (!conversation) return [];
    return [
      ...conversation.messages.map((item) => ({ ...item, type: "message" as const })),
      ...conversation.details.map((item) => ({ ...item, type: "detail" as const })),
    ].sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  }, [conversation]);

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ block: "end" });
  }, [sending, timeline.length]);

  const update = (key: keyof Draft, value: unknown) => setDraft((current) => ({ ...current, [key]: value }));
  const submit = async () => {
    if (!draft.title.trim()) return setError("请输入任务标题");
    const missingLabels = requiredFields.filter((field) => !String(draft[field] || "").trim()).map((field) => executionFieldLabels[field]);
    if (missingLabels.length) return setError(`请补全${missingLabels.join("、")}，再进入可执行`);
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const send = async () => {
    if (!task || !message.trim() || sending) return;
    const nextMessage = message.trim();
    setSending(true);
    setConversationError("");
    try {
      const next = await onSendMessage(task.id, nextMessage);
      setConversation(next);
      setMessage("");
    } catch (cause) {
      setConversationError(cause instanceof Error ? cause.message : "发送失败");
    } finally {
      setSending(false);
    }
  };

  const remove = async () => {
    if (!task || task.status === "running" || deleting) return;
    if (!window.confirm(`确认从看板删除“${task.title}”吗？\n\n只删除看板记录，原 Codex 对话不会被删除。`)) return;
    setDeleting(true);
    setError("");
    try {
      await onDelete(task.id);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="drawer-backdrop">
      <aside className="task-drawer task-chat-drawer" role="dialog" aria-modal="true" aria-labelledby="task-title">
        <header>
          <div className="drawer-heading">
            <span className="eyebrow">{task ? `AL-${task.number} · ${statusLabels[task.status]}` : "新任务"}</span>
            <h2 id="task-title">{task ? task.title : "创建任务"}</h2>
            {task ? <p><span>◷ {formatTaskStartedAt(task)}</span><span>{projects.find((project) => project.id === task.projectId)?.name || "未归属项目"}</span></p> : null}
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="关闭">×</button>
        </header>

        {task ? (
          <nav className="drawer-tabs" aria-label="任务详情视图">
            <button className={activeTab === "conversation" ? "active" : ""} type="button" onClick={() => setActiveTab("conversation")}>对话推进</button>
            <button className={activeTab === "settings" ? "active" : ""} type="button" onClick={() => setActiveTab("settings")}>任务设置</button>
          </nav>
        ) : null}

        {task && activeTab === "conversation" ? (
          <section className="conversation-pane">
            <div className="conversation-thread" aria-live="polite">
              {loadingConversation ? <div className="conversation-empty"><span className="conversation-loader" />正在读取原 Codex 对话…</div> : null}
              {!loadingConversation && !conversationError && !timeline.length ? (
                <div className="conversation-empty"><strong>这项任务还没有对话内容</strong><p>在下方发送第一条消息，系统会创建并绑定一条 Codex 对话。</p></div>
              ) : null}
              {timeline.map((item) => item.type === "message" ? (
                <article className={`conversation-message role-${item.role}`} key={`message-${item.id}`}>
                  <header><strong>{item.role === "user" ? "你" : "Codex"}</strong><time>{formatMessageTime(item.createdAt)}</time></header>
                  <p>{item.content}</p>
                </article>
              ) : (
                <details className="execution-detail" key={`detail-${item.id}`}>
                  <summary><span>执行详情</span><strong>{item.title}</strong><time>{formatMessageTime(item.createdAt)}</time></summary>
                  <pre>{item.content || "无可显示内容"}</pre>
                </details>
              ))}
              {sending ? (
                <article className="conversation-message role-assistant pending-message">
                  <header><strong>Codex</strong><span>正在执行</span></header>
                  <p><span className="conversation-loader" />正在读取当前任务状态并继续推进，这可能需要几分钟…</p>
                </article>
              ) : null}
              {conversationError ? <p className="conversation-error" role="alert">{conversationError}</p> : null}
              <div ref={threadEnd} />
            </div>
            <div className="conversation-composer">
              <label htmlFor="task-message">继续这个任务</label>
              <textarea id="task-message" value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") void send();
              }} placeholder="告诉 Codex 下一步做什么，或询问当前进度…" disabled={sending} />
              <div><small>⌘/Ctrl + Enter 发送 · 自动调度也会续接这条对话</small><button className="primary-button" type="button" onClick={() => void send()} disabled={sending || !message.trim()}>{sending ? "Codex执行中…" : "发送给 Codex"}</button></div>
            </div>
          </section>
        ) : (
          <>
            <div className="drawer-form">
              {pendingStatus === "ready" ? <div className="transition-guidance" role="status"><strong>补齐后自动进入可执行</strong><span>请完成标出的必填信息，保存后 Codex 才能安全领取这项任务。</span></div> : null}
              <label>任务标题<input value={draft.title} onChange={(event) => update("title", event.target.value)} placeholder="要完成什么结果？" /></label>
              <div className="form-row">
                <label>所属项目<select value={draft.projectId} onChange={(event) => update("projectId", event.target.value)}>{projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select></label>
                <label>优先级<select value={draft.priority} onChange={(event) => update("priority", event.target.value as TaskPriority)}><option value="urgent">紧急</option><option value="high">高</option><option value="medium">中</option><option value="low">低</option></select></label>
              </div>
              {task ? <div className="thread-binding"><strong>关联的 Codex 对话</strong><span>{task.threadId || "发送第一条消息后自动创建"}</span><small>对话开始时间由 Codex 自动记录，不能手动修改。</small></div> : null}
              <label className={requiredFields.includes("objective") ? "required-field" : undefined}>目标{requiredFields.includes("objective") ? <span>拖入可执行前必填</span> : null}<textarea aria-invalid={requiredFields.includes("objective") && !String(draft.objective || "").trim()} value={draft.objective || ""} onChange={(event) => update("objective", event.target.value)} placeholder="这项任务最终要解决什么问题？" /></label>
              <label>背景<textarea value={draft.context || ""} onChange={(event) => update("context", event.target.value)} placeholder="Codex 执行时需要知道的背景" /></label>
              <label className={requiredFields.includes("inputs") ? "required-field" : undefined}>可用输入{requiredFields.includes("inputs") ? <span>拖入可执行前必填</span> : null}<textarea aria-invalid={requiredFields.includes("inputs") && !String(draft.inputs || "").trim()} value={draft.inputs || ""} onChange={(event) => update("inputs", event.target.value)} placeholder="文件、资料、已有判断或约束" /></label>
              <label className={requiredFields.includes("acceptance") ? "required-field" : undefined}>完成标准{requiredFields.includes("acceptance") ? <span>拖入可执行前必填</span> : null}<textarea aria-invalid={requiredFields.includes("acceptance") && !String(draft.acceptance || "").trim()} value={draft.acceptance || ""} onChange={(event) => update("acceptance", event.target.value)} placeholder="看到什么证据才算完成？" /></label>
              <label>标签<input value={(draft.tags || []).join("、")} onChange={(event) => update("tags", event.target.value.split(/[、,，]/).map((item) => item.trim()).filter(Boolean))} placeholder="例如：内容、交付" /></label>
              {task ? <label>任务状态<select value={draft.status} disabled={Boolean(pendingStatus)} onChange={(event) => update("status", event.target.value as TaskStatus)}>{statuses.map((status) => <option value={status.value} key={status.value}>{status.label}</option>)}</select></label> : null}
              {task?.resultSummary ? <div className="result-box"><strong>Codex 提交结果</strong><p>{task.resultSummary}</p></div> : null}
              {error ? <p className="form-error" role="alert">{error}</p> : null}
            </div>
            <footer>
              {task ? <button className="danger-button" type="button" onClick={() => void remove()} disabled={task.status === "running" || deleting} title={task.status === "running" ? "运行中的任务不能删除" : "只删除看板记录，不删除原 Codex 对话"}>{deleting ? "删除中…" : "删除任务"}</button> : null}
              <button className="secondary-button" type="button" onClick={onClose}>取消</button>
              <button className="primary-button" type="button" onClick={submit} disabled={saving}>{saving ? "保存中…" : pendingStatus === "ready" ? "补齐并移至可执行" : task?.status === "review" && draft.status === "completed" ? "确认完成" : "保存任务"}</button>
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}

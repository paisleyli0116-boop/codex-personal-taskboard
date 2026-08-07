import { useMemo, useState } from "react";
import type { Project, ThreadImportCandidate } from "../types";

function formatStartedAt(value?: string) {
  if (!value) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

export default function ThreadImporter({ candidates, projects, loading, error, onImport, onClose }: {
  candidates: ThreadImportCandidate[];
  projects: Project[];
  loading: boolean;
  error: string;
  onImport: (threadIds: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const projectMap = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects]);
  const toggle = (threadId: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(threadId)) next.delete(threadId);
    else next.add(threadId);
    return next;
  });
  const submit = async () => {
    if (!selected.size || importing) return;
    setImporting(true);
    try {
      await onImport([...selected]);
      onClose();
    } catch {
      // The parent keeps the dialog open and displays the bridge error.
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <section className="modal-panel thread-importer" role="dialog" aria-modal="true" aria-labelledby="thread-import-title">
        <header>
          <div><span className="eyebrow">手动选择</span><h2 id="thread-import-title">导入 Codex 对话</h2><p>只有你勾选的对话会成为看板任务，原对话不会被移动或删除。</p></div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="关闭">×</button>
        </header>
        <div className="thread-import-list">
          {loading ? <div className="empty-panel">正在读取已接入项目的 Codex 对话…</div> : null}
          {!loading && error ? <div className="empty-panel import-error">{error}</div> : null}
          {!loading && !error && !candidates.length ? <div className="empty-panel">暂无可导入对话。请先接入项目，或这些对话已经在看板中。</div> : null}
          {candidates.map((candidate) => (
            <div className="thread-import-option" key={candidate.threadId}>
              <input aria-label={`选择对话：${candidate.title}`} type="checkbox" checked={selected.has(candidate.threadId)} onChange={() => toggle(candidate.threadId)} />
              <span><strong>{candidate.title}</strong><small>{projectMap.get(candidate.projectId) || "未归属项目"} · 开始于 {formatStartedAt(candidate.startedAt)}</small><p>{candidate.objective}</p></span>
            </div>
          ))}
        </div>
        <footer>
          <small>已选择 {selected.size} 项</small>
          <button className="secondary-button" type="button" onClick={onClose}>取消</button>
          <button className="primary-button" type="button" disabled={!selected.size || importing} onClick={() => void submit()}>{importing ? "导入中…" : "导入为任务"}</button>
        </footer>
      </section>
    </div>
  );
}

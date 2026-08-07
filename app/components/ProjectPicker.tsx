import type { Project } from "../types";

export default function ProjectPicker({
  projects,
  onToggle,
  onRefresh,
  onClose,
}: {
  projects: Project[];
  onToggle: (id: string, enabled: boolean) => void;
  onRefresh: () => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop">
      <section className="modal-panel project-picker" role="dialog" aria-modal="true" aria-labelledby="project-picker-title">
        <header>
          <div>
            <span className="eyebrow">接入范围</span>
            <h2 id="project-picker-title">选择 Codex 项目</h2>
            <p>只有勾选的项目会被扫描和自动调度。</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="关闭">×</button>
        </header>
        <div className="project-list">
          {projects.map((project) => (
            <label className="project-option" key={project.id}>
              <input type="checkbox" checked={project.enabled} onChange={(event) => onToggle(project.id, event.target.checked)} />
              <span className="project-avatar">{project.name.slice(0, 1)}</span>
              <span>
                <strong>{project.name}</strong>
                <small>{project.isGit ? "Git 项目 · 可隔离执行" : "本机项目"}</small>
              </span>
            </label>
          ))}
          {!projects.length ? <div className="empty-panel">还没有发现项目，请刷新一次。</div> : null}
        </div>
        <footer>
          <button className="secondary-button" type="button" onClick={onRefresh}>重新发现项目</button>
          <button className="primary-button" type="button" onClick={onClose}>完成选择</button>
        </footer>
      </section>
    </div>
  );
}

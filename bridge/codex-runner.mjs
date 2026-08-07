import { spawn } from "node:child_process";

export function buildPrompt(task) {
  return [
    "你正在执行个人任务面板中的一项已批准任务。",
    `任务编号：AL-${task.number}`,
    `标题：${task.title}`,
    `目标：${task.objective}`,
    `背景：${task.context || "无补充"}`,
    `输入：${task.inputs}`,
    `完成标准：${task.acceptance}`,
    "请在当前项目内完成可安全执行的工作并验证结果。不要发布、发送消息、付款、删除重要数据或扩大权限。若需要这些动作，停在可审核状态并说明。最终回复必须包含：完成内容、验证证据、遗留问题。不要自行宣称任务已由用户验收。",
  ].join("\n");
}

export function buildCodexArgs(project, task, prompt = buildPrompt(task)) {
  if (task.threadId) {
    return [
      "exec",
      "resume",
      "--json",
      "--skip-git-repo-check",
      task.threadId,
      prompt,
    ];
  }
  return [
    "exec",
    "--json",
    "--skip-git-repo-check",
    "-C",
    project.path,
    "-s",
    "workspace-write",
    prompt,
  ];
}

export function extractThreadId(output) {
  for (const line of String(output || "").split(/\r?\n/)) {
    try {
      const event = JSON.parse(line);
      const threadId = event.thread_id || event.threadId || event.payload?.thread_id;
      if (event.type === "thread.started" && threadId) return String(threadId);
    } catch {
      // Ignore non-JSON stderr and partial lines.
    }
  }
  return undefined;
}

export async function runCodex(project, task, { timeoutMs = 30 * 60 * 1000, prompt } = {}) {
  if (!project.path) return { ok: false, summary: "项目没有本机目录", output: "该项目当前不能由本机 Codex 执行。" };
  const args = buildCodexArgs(project, task, prompt || buildPrompt(task));
  return new Promise((resolve) => {
    const child = spawn("codex", args, { cwd: project.path, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ ok: false, summary: "Codex CLI 不可用", output: error.message });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const combined = `${stdout}\n${stderr}`.trim().slice(-24000);
      resolve({
        ok: code === 0,
        summary: code === 0 ? "Codex 已提交结果，等待你的审核" : `Codex 执行失败${signal ? `（${signal}）` : ""}`,
        output: combined || `退出码：${code}`,
        threadId: task.threadId || extractThreadId(stdout),
      });
    });
  });
}

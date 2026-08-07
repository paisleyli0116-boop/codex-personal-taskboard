import { readFile } from "node:fs/promises";
import path from "node:path";

const candidateFiles = ["PROJECT_CONTEXT.md", "README.md", "README.zh-CN.md", path.join(".ai-history", "handoff.md")];
const marker = /(?:TODO|待办|下一步|未完成|需要完成|后续)[：:\s-]*(.+)/i;

export function extractCandidateLines(content) {
  const candidates = [];
  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    if (/^\s*[-*]\s*\[[xX]\]/.test(rawLine)) continue;
    const line = rawLine.replace(/^\s*[-*#>\d.)]+\s*/, "").replace(/^\[\s\]\s*/, "").trim();
    const match = line.match(marker);
    if (!match?.[1] || match[1].length < 4) continue;
    candidates.push({ title: match[1].slice(0, 120), line: index + 1 });
  }
  return candidates;
}

export async function findProjectCandidates(project) {
  if (!project.path) return [];
  const candidates = [];
  for (const relativePath of candidateFiles) {
    try {
      const content = await readFile(path.join(project.path, relativePath), "utf8");
      for (const candidate of extractCandidateLines(content)) {
        candidates.push({
          projectId: project.id,
          title: candidate.title,
          context: `从 ${relativePath} 第 ${candidate.line} 行识别`,
          source: "candidate",
          sourceRef: `${relativePath}:${candidate.line}`,
          priority: "medium",
          status: "inbox",
        });
      }
    } catch {
      // Optional context files are frequently absent.
    }
  }
  return candidates;
}

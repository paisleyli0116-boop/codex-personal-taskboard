import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ignoredDirectories = new Set([".git", ".next", ".vinext", ".wrangler", "dist", "node_modules", "coverage"]);
const ignoredContentFiles = new Set([
  "scripts/audit-public-tree.mjs",
  "tests/public-audit.test.mjs",
]);
const binaryExtensions = new Set([".gif", ".ico", ".jpeg", ".jpg", ".pdf", ".png", ".webp", ".woff", ".woff2"]);
const contentRules = [
  { rule: "personal-home-path", pattern: /\/Users\/[A-Za-z0-9._-]+\// },
  { rule: "codex-thread-id", pattern: /codex-thread:[0-9a-f]{8}-[0-9a-f-]{20,}/i },
  { rule: "private-key", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { rule: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { rule: "openai-token", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/ },
];

function normalize(relativePath) {
  return relativePath.split(path.sep).join("/");
}

function runtimeDataRule(relativePath) {
  const normalized = normalize(relativePath);
  return normalized === "bridge/data" || normalized.startsWith("bridge/data/") || normalized === "logs" || normalized.startsWith("logs/") || /(?:\.backup|\.before-[^/]+)$/.test(normalized);
}

export async function auditPublicTree(rootDir) {
  const root = path.resolve(rootDir);
  const violations = [];

  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      const relativePath = path.relative(root, absolutePath);
      const normalizedPath = normalize(relativePath);
      if (runtimeDataRule(relativePath)) {
        violations.push({ file: normalizedPath, rule: "private-runtime-data" });
        if (entry.isDirectory()) continue;
      }
      if (entry.isDirectory()) {
        if (ignoredDirectories.has(entry.name) || normalizedPath.startsWith("docs/superpowers/")) continue;
        await walk(absolutePath);
        continue;
      }
      if (!entry.isFile() || entry.name === ".git" || ignoredContentFiles.has(normalizedPath) || binaryExtensions.has(path.extname(entry.name).toLowerCase())) continue;
      if ((await stat(absolutePath)).size > 8 * 1024 * 1024) continue;
      const buffer = await readFile(absolutePath);
      if (buffer.includes(0)) continue;
      const source = buffer.toString("utf8");
      for (const { rule, pattern } of contentRules) {
        if (pattern.test(source)) violations.push({ file: normalizedPath, rule });
      }
    }
  }

  await walk(root);
  return violations;
}

async function main() {
  const rootDir = process.argv[2] || process.cwd();
  const violations = await auditPublicTree(rootDir);
  if (!violations.length) {
    console.log("Public tree audit passed.");
    return;
  }
  for (const violation of violations) console.error(`${violation.file}: ${violation.rule}`);
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

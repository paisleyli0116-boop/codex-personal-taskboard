import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("服务端渲染个人项目任务面板", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Codex 个人任务面板<\/title>/i);
  assert.match(html, /任务面板/);
  assert.match(html, /待梳理/);
  assert.match(html, /可执行/);
  assert.match(html, /进行中/);
  assert.match(html, /待审核/);
  assert.match(html, /已完成/);
  assert.match(html, /导入 Codex 对话/);
  assert.doesNotMatch(html, /codex-preview/);
  assert.doesNotMatch(html, /react-loading-skeleton/);
});

test("桥接连接完成前显示载入状态而不是空任务面板", async () => {
  const response = await render();
  const html = await response.text();

  assert.match(html, /正在载入任务数据/);
  assert.doesNotMatch(html, /添加第一项任务/);
  assert.doesNotMatch(html, /暂无任务/);
});

test("移除临时预览并保留产品级元数据", async () => {
  const [css, page, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /TaskboardApp/);
  assert.match(layout, /title:\s*"Codex 个人任务面板"/);
  assert.match(css, /\.task-card/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.doesNotMatch(layout, /codex-preview|_sites-preview/);

  await assert.rejects(
    access(new URL("app/_sites-preview", templateRoot)),
  );
});

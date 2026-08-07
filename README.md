# Codex Personal Taskboard

[English](README.en.md) · [隐私说明](PRIVACY.md) · [安全策略](SECURITY.md)

一个本机优先的 Codex 个人任务面板：你决定哪些项目和对话进入看板，Codex 可以在同一条对话里继续沟通，也可以按任务状态自动执行。

![Codex Personal Taskboard 演示](docs/images/taskboard-demo.jpg)

## 核心能力

- 手动创建任务，拖动卡片在“待梳理、可执行、进行中、待审核、已完成、阻塞”之间推进。
- 每个任务显示开始时间；由 Codex 对话导入的任务沿用原对话开始时间。
- 点击任务可查看原 Codex 对话、继续发送消息，并让 Codex 从当前上下文继续执行。
- Codex 对话不会自动变成项目或任务；必须在“导入 Codex 对话”中明确勾选。
- 支持安全单删，以及对“待梳理”和“阻塞”任务的批量清理；不会删除原 Codex 对话。
- 可从已接入项目的 `PROJECT_CONTEXT.md`、`README.md` 和 `.ai-history/handoff.md` 识别候选事项。
- 自动调度只领取资料完整的“可执行”任务；执行结果只进入“待审核”，只有用户能确认完成。
- 网页面板、Bridge、任务数据和 Codex 插件均运行在本机。

## 系统要求

- macOS
- Node.js 22.13.0 或更高版本
- Codex 桌面应用或 Codex CLI（网页面板可独立运行；对话续接与插件能力需要 Codex）
- Git

## 一键安装

```bash
git clone https://github.com/paisleyli0116-boop/codex-personal-taskboard.git
cd codex-personal-taskboard
./scripts/install-local.sh
open http://localhost:3000/
```

安装脚本会安装依赖、构建网页、创建当前用户专属的 macOS LaunchAgent，并将仓库内的 `codex-taskboard` 插件加入 Codex。插件安装后请新建一个 Codex 对话再使用。

只想临时前台运行：

```bash
./scripts/start-local.sh
```

## 使用流程

1. 打开“管理接入项目”，只勾选当前要管理的本机项目。
2. 手动新建任务；或点击“导入 Codex 对话”，只选择确实要推进的对话。
3. 在“待梳理”补全目标、可用输入和完成标准。
4. 将任务拖入“可执行”，等待自动调度或点击“立即扫描”。
5. 点击任务查看对话、继续沟通；Codex 自动执行也会续接同一条对话。
6. 在“待审核”检查真实结果，通过后由你确认“已完成”。

## 停止与卸载

```bash
./scripts/stop-local.sh
./scripts/uninstall-local.sh
```

默认卸载会保留 `bridge/data/` 中的本机任务数据。只有明确需要永久删除时才运行：

```bash
./scripts/uninstall-local.sh --delete-data
```

## 隐私边界

- 任务、项目路径、执行记录保存在本机 `bridge/data/`，该目录不会进入 Git。
- Bridge 只监听 `127.0.0.1:4317`，网页默认位于 `http://localhost:3000/`。
- 读取对话时只访问当前用户的本机 Codex 数据；项目和对话必须由用户明确接入或导入。
- 删除看板任务不会删除 Codex 原对话。
- 本项目本身不提供遥测或云端同步；Codex CLI 的联网行为仍受你自己的 Codex 配置和服务条款约束。

详见 [PRIVACY.md](PRIVACY.md) 和 [SECURITY.md](SECURITY.md)。

## 开发与验证

```bash
npm ci
npm run lint
npm test
npm run test:bridge
npm run audit:public
```

## 许可

[MIT](LICENSE)

# Codex Personal Taskboard

[中文](README.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md)

A local-first personal taskboard for Codex. You decide which projects and conversations become tasks. Codex can continue the same conversation interactively or execute eligible tasks automatically.

![Codex Personal Taskboard demo](docs/images/taskboard-demo.jpg)

## Features

- Create tasks manually and drag cards across Inbox, Ready, Running, Review, Completed, and Blocked.
- Show a start time for every task; imported tasks keep the original Codex conversation start time.
- Open a task to read and continue its Codex conversation.
- Conversations are never imported automatically. The user must explicitly select each conversation.
- Delete individual non-running tasks or clear Inbox/Blocked tasks without deleting original Codex conversations.
- Discover candidate items from selected project context files.
- Automatically execute only complete Ready tasks. Codex submits results to Review; only the user can mark them Completed.
- Run the web app, local bridge, task data, and Codex plugin on your Mac.

## Requirements

- macOS
- Node.js 22.13.0 or newer
- Codex desktop or Codex CLI for conversation continuation and plugin tools
- Git

## Install

```bash
git clone https://github.com/paisleyli0116-boop/codex-personal-taskboard.git
cd codex-personal-taskboard
./scripts/install-local.sh
open http://localhost:3000/
```

The installer installs dependencies, builds the app, creates per-user macOS LaunchAgents, and installs the bundled `codex-taskboard` plugin. Start a new Codex conversation after plugin installation.

For a temporary foreground session:

```bash
./scripts/start-local.sh
```

## Stop or uninstall

```bash
./scripts/stop-local.sh
./scripts/uninstall-local.sh
```

Uninstalling preserves local task data by default. Permanent deletion requires an explicit flag:

```bash
./scripts/uninstall-local.sh --delete-data
```

## Privacy

Task data and project paths remain under `bridge/data/`, which is ignored by Git. The bridge listens on `127.0.0.1:4317`; the web app defaults to `http://localhost:3000/`. The project has no telemetry or cloud sync. Codex CLI network behavior remains governed by your own Codex configuration and service terms.

See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md) for details.

## Development

```bash
npm ci
npm run lint
npm test
npm run test:bridge
npm run audit:public
```

## License

[MIT](LICENSE)

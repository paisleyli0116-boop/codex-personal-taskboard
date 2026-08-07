#!/bin/zsh
set -euo pipefail

TASKBOARD_DIR="${0:A:h:h}"
cd "$TASKBOARD_DIR"

if [[ ! -d node_modules ]]; then
  npm ci
fi

node bridge/server.mjs &
BRIDGE_PID=$!

cleanup() {
  kill "$BRIDGE_PID" 2>/dev/null || true
}

trap cleanup EXIT INT TERM
print "正在启动 Codex 个人任务面板：http://localhost:3000/"
npm run dev

#!/bin/zsh
set -euo pipefail

for label in com.codex-personal-taskboard.bridge com.codex-personal-taskboard.web; do
  launchctl bootout "gui/$UID/$label" >/dev/null 2>&1 || true
done

print "Codex 个人任务面板后台服务已停止。"

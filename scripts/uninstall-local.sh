#!/bin/zsh
set -euo pipefail

TASKBOARD_DIR="${0:A:h:h}"
LAUNCH_AGENTS_DIR="$HOME/Library/LaunchAgents"
LOAD_AGENTS=true
DELETE_DATA=false

while (( $# > 0 )); do
  case "$1" in
    --launch-agents-dir)
      LAUNCH_AGENTS_DIR="$2"
      shift 2
      ;;
    --no-load)
      LOAD_AGENTS=false
      shift
      ;;
    --delete-data)
      DELETE_DATA=true
      shift
      ;;
    *)
      print -u2 "未知参数：$1"
      exit 2
      ;;
  esac
done

if [[ "$LOAD_AGENTS" == true ]]; then
  for label in com.codex-personal-taskboard.bridge com.codex-personal-taskboard.web; do
    launchctl bootout "gui/$UID/$label" >/dev/null 2>&1 || true
  done
  if command -v codex >/dev/null 2>&1; then
    codex plugin remove codex-taskboard@codex-personal-taskboard >/dev/null 2>&1 || true
    codex plugin marketplace remove codex-personal-taskboard >/dev/null 2>&1 || true
  fi
fi

rm -f \
  "$LAUNCH_AGENTS_DIR/com.codex-personal-taskboard.bridge.plist" \
  "$LAUNCH_AGENTS_DIR/com.codex-personal-taskboard.web.plist"

DATA_DIR="$TASKBOARD_DIR/bridge/data"
if [[ "$DELETE_DATA" == true ]]; then
  if [[ "$DATA_DIR" != "$TASKBOARD_DIR/bridge/data" || "$TASKBOARD_DIR" == "/" ]]; then
    print -u2 "数据目录校验失败，已停止删除。"
    exit 1
  fi
  rm -rf "$DATA_DIR"
  print "任务面板已卸载，本机任务数据已按你的明确要求删除且不可恢复。"
else
  print "任务面板已卸载；任务数据仍保留在：$DATA_DIR"
fi

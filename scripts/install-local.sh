#!/bin/zsh
set -euo pipefail

TASKBOARD_DIR="${0:A:h:h}"
LAUNCH_AGENTS_DIR="$HOME/Library/LaunchAgents"
LOAD_AGENTS=true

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
    *)
      print -u2 "未知参数：$1"
      exit 2
      ;;
  esac
done

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  print -u2 "需要先安装 Node.js 22.13.0 或更高版本。"
  exit 1
fi

node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || (major === 22 && minor < 13)) { console.error("需要 Node.js 22.13.0 或更高版本，当前为 " + process.versions.node); process.exit(1); }'

cd "$TASKBOARD_DIR"
print "正在安装依赖…"
npm ci
print "正在构建任务面板…"
npm run build

mkdir -p "$LAUNCH_AGENTS_DIR" "$TASKBOARD_DIR/logs"
node "$TASKBOARD_DIR/scripts/launch-agents.mjs" \
  --root "$TASKBOARD_DIR" \
  --output "$LAUNCH_AGENTS_DIR" \
  --node "$(command -v node)" \
  --npm "$(command -v npm)" \
  --logs "$TASKBOARD_DIR/logs"

BRIDGE_PLIST="$LAUNCH_AGENTS_DIR/com.codex-personal-taskboard.bridge.plist"
WEB_PLIST="$LAUNCH_AGENTS_DIR/com.codex-personal-taskboard.web.plist"
plutil -lint "$BRIDGE_PLIST" "$WEB_PLIST" >/dev/null

if [[ "$LOAD_AGENTS" == true ]]; then
  for label in com.codex-personal-taskboard.bridge com.codex-personal-taskboard.web; do
    launchctl bootout "gui/$UID/$label" >/dev/null 2>&1 || true
  done
  launchctl bootstrap "gui/$UID" "$BRIDGE_PLIST"
  launchctl bootstrap "gui/$UID" "$WEB_PLIST"
  if command -v codex >/dev/null 2>&1; then
    codex plugin marketplace add "$TASKBOARD_DIR" >/dev/null 2>&1 || true
    codex plugin add codex-taskboard@codex-personal-taskboard >/dev/null
    print "Codex 任务面板插件已安装；请新建一个 Codex 对话后使用。"
  else
    print "未找到 Codex CLI，网页任务面板已安装，插件步骤已跳过。"
  fi
  print "安装完成：http://localhost:3000/"
else
  print "安装文件已生成（测试模式，未加载后台服务）。"
fi

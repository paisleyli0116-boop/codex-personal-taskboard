---
name: taskboard
description: 管理用户的本机 Codex 个人任务面板。用于查看项目和任务、创建或更新任务、识别候选事项、触发扫描、汇报待审核或阻塞工作，以及用户提到任务面板、看板、项目推进或自动执行时。
---

# Codex 个人任务面板

通过 `codex-taskboard` MCP 工具操作本机任务面板。

## 工作规则

1. 先调用 `taskboard_get_state` 获取真实状态，不根据聊天内容猜测任务状态。
2. 用户要求推进工作时，只触发已经处于 `ready` 且目标、输入、完成标准齐全的任务。
3. 新发现事项默认进入 `inbox`，不要直接视为已批准执行。
4. 不要把全部 Codex 对话自动变成任务；只有用户明确选中的对话才可以导入。
5. Codex 完成执行后只能把任务送入 `review`；只有用户可以确认 `completed`。
6. 删除任务或批量清理必须来自用户明确请求；删除看板记录不会删除原 Codex 对话。
7. 发布、发消息、付款、删除重要数据或扩大权限等动作必须停在待审核状态。
8. 如果本机桥接服务未连接，明确提示运行项目中的 `scripts/start-local.sh`，不要伪造结果。

## 常用流程

- 看进度：调用 `taskboard_get_state`，按 `running`、`review`、`blocked`、`ready` 汇总。
- 接入项目：先 `taskboard_discover_projects`，再根据用户明确选择调用 `taskboard_set_project_enabled`。
- 创建任务：用 `taskboard_create_task`。若信息不完整，保持 `inbox`。
- 导入对话：先调用 `taskboard_list_thread_candidates`，只把用户明确选择的 ID 传给 `taskboard_import_threads`。
- 删除任务：用户明确指定后调用 `taskboard_delete_task`；批量清理只允许 `inbox` 或 `blocked`。
- 自动推进：先检查状态，再调用 `taskboard_scan`。返回的是本轮计划与执行开关，不等于用户已验收完成。
- 识别事项：调用 `taskboard_scan_candidates`，结果进入待梳理。
- 打开界面：调用 `taskboard_open`，把返回的本机链接交给用户。

# Privacy

Codex Personal Taskboard is local-first and does not include analytics, telemetry, advertising, or a hosted synchronization service.

## Data stored locally

- Tasks, projects, activity, settings, and run records are stored in `bridge/data/`.
- Service logs are stored in `logs/`.
- Imported conversation identifiers reference conversations already present in the current user's local Codex data.
- Project discovery may read local Codex project metadata. Conversation content is read only when the user opens or explicitly imports a conversation.

Both `bridge/data/` and `logs/` are excluded from Git and from public release archives.

## Network behavior

- The bridge binds to `127.0.0.1` and accepts browser origins only from `localhost` or `127.0.0.1`.
- The taskboard itself does not upload task data.
- When a user asks Codex to continue or automatically execute a task, the local Codex CLI may communicate with OpenAI according to the user's Codex configuration and applicable service terms.
- Installing dependencies and plugins contacts their normal package or Git sources.

## User control

- Projects must be explicitly enabled.
- Codex conversations must be explicitly selected before becoming tasks.
- Deleting a taskboard task does not delete its original Codex conversation.
- Uninstalling preserves task data unless `--delete-data` is explicitly provided.

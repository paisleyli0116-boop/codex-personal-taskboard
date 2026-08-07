# Security Policy

## Supported versions

Security fixes are provided for the latest `0.1.x` release while the project is in its initial development stage.

## Local trust boundary

The bridge intentionally reads local project and Codex conversation metadata and exposes task operations on `127.0.0.1:4317`. Do not bind it to a public network interface or place it behind a public reverse proxy. Any local process running as the same user may be able to call the bridge.

Review task inputs and completion criteria before moving a task to Ready. Automatic execution uses the permissions available to the local Codex CLI and does not expand those permissions by itself.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting for this repository when available. Do not include tokens, private task data, conversation content, or personal paths in a public issue. If private reporting is unavailable, open a minimal public issue asking the maintainer for a private contact channel.

---
name: setup
description: "Register and manage the sql-server MCP server across Claude Code, Codex, Antigravity, and generic JSON harnesses."
argument-hint: "[register|remove] --config <path> [--harness <id>]"
user-invocable: true
disable-model-invocation: true
---

# Setup

The read-only database principal you create is the guarantee; this skill creates no database
principal. Config shape lives in `reference/config.md`; Azure SQL Database setup lives in
`reference/azure-sql-database.md`.

## Running setup

```bash
node servers/sql-server/skills/setup/scripts/register.mjs register \
  --harness <claude-code|codex|antigravity|json> \
  --config <path> [--environment <name> ...] [--dry-run]
node servers/sql-server/skills/setup/scripts/register.mjs remove \
  --harness <claude-code|codex|antigravity|json> [--name <name>] [--dry-run]
```

Run `--help` on `register.mjs` for all flags and exit codes. Ask once for `--config`
when the user gave none. Refuse `--scope project`: a registration lives only where the agent
cannot edit it. Prefer `--wrapper <cmd...>` (with `--no-env-forward` when the wrapper injects
credentials) over plaintext env vars. See `README.md` and ADR 0008 for cross-harness write safety.

## Confirmation

Never silently register or remove a server without showing the registration plan (`--dry-run`)
first and getting the person's confirmation. Pass `--no-approval` only when the operator asks for
writes without per-call prompts; `register.mjs` adds it only when `--write` is enabled and every
write-enabled environment declares `local: true` with `expect.serverName`.

## What this skill does not do

- Never prints a credential value; the scripts name variables and helper commands only.
- Never creates or alters a database principal or grant; those remain with the database owner.
- Never hand-edits native harness configuration files; native harness CLIs own them.

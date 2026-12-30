---
name: setup
description: "Set up, check, register, and manage the sql-server MCP server across Claude Code, Codex, Antigravity, and generic JSON harnesses: Node.js, config, environments, grants, and pending audit records."
argument-hint: "[check|status|diff|apply|init|register|rollback|…] --config <path> [--harness <id>]"
user-invocable: true
disable-model-invocation: true
---

# Setup

The read-only database principal you create is the guarantee; this skill creates no database
principal. Config shape lives in `reference/config.md`; Azure SQL Database setup lives in
`reference/azure-sql-database.md`.

## Running setup

```bash
node servers/sql-server/skills/setup/scripts/check-setup.mjs <action> --config <path> [options]
node servers/sql-server/skills/setup/scripts/register.mjs register \
  --harness <claude-code|codex|antigravity|json> \
  --config <path> [--environment <name> ...] [--dry-run]
```

Run `--help` on either script for all actions, flags, and exit codes. Ask once for `--config`
when the user gave none. Refuse `--scope project`: a registration lives only where the agent
cannot edit it. Prefer `--wrapper <cmd...>` (with `--no-env-forward` when the wrapper injects
credentials) over plaintext env vars. See `README.md` and ADR 0008 for cross-harness write safety.

## Confirmation

Every mutating action prints its plan and writes nothing until rerun with `--yes`. Show the
person the printed change and rerun with `--yes` only after they confirm it. Two rules hold
whatever `--yes` says:

- When a stored registration names the config, setup never writes it directly. It prints the
  arguments for `apply_config` for a narrowing change; call that tool with them so the person
  approves. A widening change is a hand edit of the config file followed by restarting the MCP
  server.
- Never silently register a server without showing the registration plan (`--dry-run`) first.

Pass `--no-approval` only when the operator asks for writes without per-call prompts; setup adds
it only when every write-enabled environment declares `local: true`, and never removes approval
from `apply_config`.

## What this skill does not do

- Never prints a credential value; the scripts name variables and helper commands only.
- Never creates or alters a database principal or grant; those remain with the database owner.
- Never hand-edits native harness configuration files; native harness CLIs own them.

# Review policy

Review policy for `melodic-software/tools`. The rules below cover the Model Context Protocol servers in `servers/`, their packages in `packages/` and their checks in `scripts/`; the rest of the repository has no rules of its own. Inherits the organization four-axis baseline and owner stop contract in [`standards/review/policy-defaults.md`](https://github.com/melodic-software/standards/blob/main/standards/review/policy-defaults.md).

## Risk

- **Cross-harness write safety ([ADR 0008](../adr/0008-fail-closed-remote-writes-without-verified-harness-approval.md)).** Servers exposing remote write or config-mutation tools must declare `capabilities.requiresInteractiveApproval: true` outside the fixed-mode exemption. Treat an omitted declaration as requiring approval. Verify that every protected tool emits `_meta["anthropic/requiresUserInteraction"]: true` and that any harness marked `supportsInteractiveApproval: true` enforces unskippable per-call approval. Never trust self-reported `clientInfo.name` as a security boundary.
- **Database, API, and credential boundaries (`servers/*`, [ADR 0007](../adr/0007-sql-server-read-tier-and-cross-harness-write-safety.md)).** SQL Server read-tier safety depends on read-only database grants and fixed environment allow-lists; never rely on SQL statement parsing as a security boundary for reads or writes. Miro and SQL Server secret/identity adapters (`env`, `command`, `entra-default`, `sql-login`, `cache`) must never leak tokens, connection strings, or PII into logs, error messages, or MCP tool responses.
- **Automated boundaries ([ADR 0006](../adr/0006-vendor-agnostic-mcp-workspace-and-harness-seams.md)).** Consumer/harness-agnostic hygiene (`scripts/check-agnostic.mjs`), workspace/port/SDK isolation, zero runtime dependencies on `@melodic-software/mcp-skills` and `@melodic-software/harness-registrar`, publish-ready ESM `exports`, and MCP stdio stream purity (`scripts/check-workspace-boundaries.mjs`, `biome.json` `noConsole`) must stay green and never be weakened without owner approval.

## Architecture

- **Native harness registration:** Delegate Claude Code and Codex registration strictly to `claude mcp` and `codex mcp` (never hand-editing `~/.claude.json` or `~/.codex/config.toml`), and default Antigravity to `--mode plugin` over `--mode global`.
- **Skill catalog hardening (`packages/mcp-skills`):** Preserve symlink/traversal rejection, bounded skill-bundle limits, and canonical `skill://` URIs.

## Decisions

- Escalate changes that weaken either fail-closed guard (`requiresInteractiveApproval` / `UNVERIFIED_WRITE_HARNESS` or `emitsUserInteractionMeta` / `UNVERIFIED_WRITE_SERVER`), mark an additional harness adapter as `supportsInteractiveApproval: true`, loosen `scripts/check-agnostic.mjs` or `scripts/check-workspace-boundaries.mjs`, add runtime dependencies to `@melodic-software/mcp-skills`, or introduce new first-party MCP servers or breaking CLI/descriptor contracts.
- Routine bug fixes, test additions, server tool refinements, and documentation updates within settled ADR invariants proceed autonomously.

## Break-glass

- Red-`main` recovery reverts and urgent credential-leak, write-safety, or path-traversal fixes labeled `break-glass` may bypass non-security ceremony once `npm run check:servers` and the lint pass.
- Break-glass never relaxes `check:agnostic`, `check-workspace-boundaries`, ADR 0008 cross-harness write guards, secret-redaction checks, or `docs/review/policy.md` self-edit review.

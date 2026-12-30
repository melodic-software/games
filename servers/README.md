# MCP servers

Vendor-agnostic first-party Model Context Protocol (MCP) servers, shared SEP-2640 skills loader (`packages/mcp-skills`), multi-harness registrar (`packages/harness-registrar`), and GitHub CLI reader (`packages/github-cli`). Terms are defined in [`GLOSSARY.md`](../GLOSSARY.md).

## Servers

| Server | README |
| --- | --- |
| `@melodic-software/sql-server-mcp` | [`servers/sql-server/README.md`](sql-server/README.md) |
| `@melodic-software/host-inspect-mcp` | [`servers/host-inspect/README.md`](host-inspect/README.md) |
| `@melodic-software/cloud-agent-mcp` | [`servers/cloud-agent/README.md`](cloud-agent/README.md) |
| `@melodic-software/github-wait-mcp` | [`servers/github-wait/README.md`](github-wait/README.md) |

> **Miro:** `@melodic-software/miro-mcp` has been retired after Miro retired `@mirohq/miro-api` in favor of its official hosted OAuth 2.1 MCP server. Register `https://mcp.miro.com` directly through your harness's native remote MCP seam.

## Transport & Packaging Doctrine

1. **CLI-first for stateless commands.** When a vendor or system CLI already solves a stateless task cleanly, invoke the CLI directly instead of wrapping it in a redundant MCP server.
2. **Direct native registration for vendor-hosted Streamable HTTP endpoints.** Register vendor-hosted remote MCP servers directly through each harness's native seam (`mcp-register register --url <url>`, `claude mcp add --transport http`, or `codex mcp add --url`) with zero local wrapper plugins or proxy shims.
3. **First-party custom MCP servers only for real boundaries or missing capabilities.** Build and maintain a server under `servers/*` only when adding an enforced security boundary (such as SQL Server read-only principal isolation, row bounds, and interactive approval) or missing domain workflows (such as pull-on-demand host inspection or bounded cloud-agent orchestration), shipping SEP-2640 skills alongside its tools.

## Registration notes

The packages are not on npm; run the first three commands of the [setup](../README.md) and `npm run build`, and register from a built checkout. Prefer `--wrapper` with a secret-injecting launcher over `--env` so tokens never appear in shell history, `--dry-run` output, or plaintext harness configs. See each server's README (for example [host-inspect](host-inspect/README.md#registration)) and [`docs/adr/0008`](../docs/adr/0008-fail-closed-remote-writes-without-verified-harness-approval.md) for cross-harness write-safety rules.

## Architecture Decision Records

- [ADR 0006: Keep servers independent of any AI coding tool, and isolate registration in adapters](../docs/adr/0006-vendor-agnostic-mcp-workspace-and-harness-seams.md)
- [ADR 0007: Enforce SQL Server read-only access through database login grants](../docs/adr/0007-sql-server-read-tier-and-cross-harness-write-safety.md)
- [ADR 0008: Require server metadata and verified harness approval for remote writes](../docs/adr/0008-fail-closed-remote-writes-without-verified-harness-approval.md)

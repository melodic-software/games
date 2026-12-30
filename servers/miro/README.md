# `@melodic-software/miro-mcp`

Vendor-agnostic MCP server for managing Miro boards, sticky notes, frames,
connectors, and tags, with bundled SEP-2640 skills (`skill://miro-boards/SKILL.md`).

## Requirements

- Node.js `>=24.0.0`
- A Miro REST API token from
  <https://miro.com/app/settings/user-profile/apps>
- For registration, a built checkout: the packages are not on npm. Run
  the first three commands of the [setup](../../README.md),
  `npm run build`, and the commands below, from the repository root

## Authentication

Pass your Miro REST API token via `MIRO_API_TOKEN`. Discovery (`initialize`,
`tools/list`, `resources/list`, `skills/list`) works without a token; tool
calls return an actionable error when unset.

### Injecting `MIRO_API_TOKEN` with a Secret Wrapper (Optional)

Instead of storing plaintext tokens in harness config files, wrap the server
command with any secret-injecting CLI using `mcp-register --wrapper <cmd...>`:

```bash
node packages/harness-registrar/dist/bin.js register \
  --harness claude-code \
  --scope user \
  --name miro \
  --requires-interactive-approval \
  --emits-user-interaction-meta \
  --wrapper "<secret-wrapper> --env MIRO_API_TOKEN=<secret-ref> --" \
  -- node "$PWD/servers/miro/dist/index.js"
```

## Multi-Harness Registration (`mcp-register`)

Add `--dry-run` to preview the exact command or file output before applying.
Miro writes and deletions require per-call approval under
[ADR 0008](../../docs/adr/0008-fail-closed-remote-writes-without-verified-harness-approval.md).
Claude Code enforces approval. The default `createMiroDescriptor()` launch
declares `emitsUserInteractionMeta: true`; for a custom `url`, `command`, or
`args`, set that option or pass `--emits-user-interaction-meta` only after
verifying that every protected tool emits the metadata. Registration on
`codex`, `antigravity`, and `json` fails closed unless you explicitly pass
`--unsafe-allow-unverified-write`.

### Claude Code

```bash
node packages/harness-registrar/dist/bin.js register \
  --harness claude-code \
  --scope user \
  --name miro \
  --requires-interactive-approval \
  --emits-user-interaction-meta \
  --env MIRO_API_TOKEN=your-token \
  -- node "$PWD/servers/miro/dist/index.js"
```

### Codex

```bash
node packages/harness-registrar/dist/bin.js register \
  --harness codex \
  --name miro \
  --requires-interactive-approval \
  --unsafe-allow-unverified-write \
  --env MIRO_API_TOKEN=your-token \
  -- node "$PWD/servers/miro/dist/index.js"
```

### Antigravity

Defaults to `--mode plugin` (pass `--mode global` to merge into global `mcp_config.json`):

```bash
node packages/harness-registrar/dist/bin.js register \
  --harness antigravity \
  --mode plugin \
  --name miro \
  --requires-interactive-approval \
  --unsafe-allow-unverified-write \
  --env MIRO_API_TOKEN=your-token \
  -- node "$PWD/servers/miro/dist/index.js"
```

### Generic `mcpServers` JSON

```bash
node packages/harness-registrar/dist/bin.js register \
  --harness json \
  --name miro \
  --requires-interactive-approval \
  --unsafe-allow-unverified-write \
  --env MIRO_API_TOKEN=your-token \
  -- node "$PWD/servers/miro/dist/index.js"
```

# `@melodic-software/github-wait-mcp`

Waits until a GitHub pull request or workflow run needs attention. A JSON CLI (`github-wait`) and an MCP stdio server (`github-wait-mcp`, tool `wait_for_github`) share one core (`src/core.ts`). Neither changes a repository or needs configuration.

Both use the account that `gh` is signed in to and have no repository allowlist, so a wait can read every repository that this account can read. For an agent that must not, sign `gh` in with a token limited to the repositories it needs. Titles, check names and event data come from other people: treat them as untrusted.

```bash
github-wait --repo acme/demo-app --kind pr --id 42
github-wait --repo acme/demo-app --kind run --id 987654321 --timeout 600 --fail-on-timeout
```

Run `github-wait --help` for every option and exit code.

## What a wait ends on

Pull requests and workflow runs are accepted. Issues are refused, because no source reports their changes.

- **Pull requests:** until the pull request is settled, which means that nothing more happens until someone acts. `outcome` says why: `merged`, `closed`, `checks-failed`, `merge-conflict`, `left-merge-queue`, `needs-review` or `checks-passed` (nobody has asked GitHub to merge it). `status` lists the failed checks. Only the newest run of each check counts.
- **Pull requests with `events`** (CLI: `--event`): until the first of these events, for example a comment. GitHub does not replay events, so one sent while the listener is still connecting can be missed until the timeout.
- **Runs:** until the run completes.

Without `timeoutSeconds` (CLI: `--timeout`), a wait lasts [`DEFAULT_WAIT_SECONDS`](src/core.ts). A timed-out wait returns `timedOut: true`; call again to keep waiting. Set your harness's tool timeout above the longest wait you use, because some stop a tool call after 60 seconds by default.

## How it waits

A wait listens for live events (`gh event listen`, a GitHub CLI preview) and reads the state again after each event, and every 90 seconds in case one was missed. A run without a pull request has no live events. In that case, or when events are unavailable, the wait checks every [`DEFAULT_CHECK_INTERVAL_SECONDS`](src/gh-change-waiter.ts). Reading a pull request costs 1 point of the hourly GraphQL limit per 100 checks. Reading a run that has not changed is free, but an active run changes often.

GitHub keeps at most 100 event subscriptions for an account, each for 24 hours. `gh event listen` reuses one with the same pull request and events. A wait without `events` deletes its subscription once the pull request is merged or closed. Before that it stays, because other waits may share it. At the limit, these waits check at the interval, but a wait with `events` fails.

The result says how the change was seen (`observedBy`) and, if live events failed, why (`fallbackReason`). If the wait finished but the follow-up read failed, `statusError` holds the reason. When GitHub's rate limit is used up, a wait pauses until the reset time, or stops with an error if the limit would outlast it.

## Registration

The packages are not on npm. Run the first three commands of the [setup](../../README.md) and `npm run build` first, and the command below from the repository root.

```bash
node packages/harness-registrar/dist/bin.js register \
  --harness antigravity \
  --mode plugin \
  --name github-wait \
  --read-only \
  -- node "$PWD/servers/github-wait/dist/index.js"
```

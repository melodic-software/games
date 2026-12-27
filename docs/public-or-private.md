# Public or private

Everybody can read this repository, download it and keep it. Making it private later calls nothing back.

| It is | It lives |
| --- | --- |
| A tool that games share | Here |
| An experiment, or a game you are happy to give away | Here |
| A game that may be sold, or you are not sure | In its own private repository, from its first day |

If an experiment here turns out to be worth selling, start a private repository that day. The experiment itself stays public.

## Check limits and manual guardrails

`npm run check` (`tools/repository-checks/checks/`) runs in local hooks and CI to enforce `"mayBeSold": false`, forbidden kits/keys/archives, asset and `vendor/` license records, `games.privateWords` scanning, and unpushed-commit history checks, printing the exact fix on any failure.

Manual rules no check can enforce:

- Third-party assets must come from verified original makers with a clear redistributable license — never ripped or extracted from commercial games, never using placeholder provenance, and never fetched against a site's `robots.txt` or automated-fetch policy.
- No check reads pull request text or git tags, verifies honesty of a license record or `"mayBeSold"` flag, detects personal info in text or pictures, catches private-word nicknames/typos/binary media, or spots copied code outside `vendor/`.
- Never name a private game here: not in a file, a commit message, a branch name, or a pull request.

## Start a private game

1. Make a repository beside this one: `git init ../<name>`, then push it to an empty private GitHub repository when ready.
2. From here, run `npm run new -- games/<name> --engine <engine> --may-be-sold yes --root ../<name>`.
3. Check it with `npm run check -- --root ../<name>` (a fresh private repo has no hooks or CI yet).

## Use a shared part in it

Link a library from a sibling checkout of this repository (run `npm ci` here first if needed):

```sh
npm install ../games/libraries/<part> --workspace games/<game>
```

- A `git pull` here updates the linked game; pin a version with `git worktree add ../games-for-<game> <commit>` and link to that worktree. Anyone cloning the private repo needs this repo beside it.
- Browser games need this `vite.config.ts` so Vite allows files from the sibling repo and avoids bundling two copies of `three`:

```ts
import { defineConfig, searchForWorkspaceRoot } from "vite";

export default defineConfig({
  resolve: { dedupe: ["three"] },
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), "../../../games"] } },
});
```

Run shared commands from this repository (omit `--root` so you run this repository's tools; game paths start from here as `../<name>/...`):

```sh
npm run toolbox -- <tool> --game ../<name>/games/<game>
npm run toolbox -- mcp --help
```

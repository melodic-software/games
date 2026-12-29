# tools

Shared tools and libraries, including the starters and engine checks for games, and servers that connect AI agents to other programs through the Model Context Protocol (MCP). There is also room for experiments, and for games that are free for everybody to see. Any engine or none, 2D or 3D, with their pictures, sounds and models.

```sh
npm ci            # installs the packages
npm run prepare   # installs the commit hook, which looks at files before they can leave this computer
npm run engines   # fetches the engines that can be fetched, into .work/
npx playwright-core install chromium    # the browser that shared tools are tested with
npm run check     # looks at every file, checks types, tests the tools and servers, opens every project it can
```

What it cannot do is printed as `NOT CHECKED`. Nobody has opened the Unity and Unreal starters yet.

| Folder | Holds |
| --- | --- |
| `games/`, `experiments/` | What is played. Each one stands alone, and none needs another |
| `libraries/` | What games and tools build on, such as controls, sliders for values, or a small web server |
| `tools/` | What people and agents start: they look at pages, make pictures or show choices. `tools/command-runner/` starts them |
| `tools/repository-checks/` | What looks at this repository, and the starters for new games |
| `servers/` | [MCP servers](servers/README.md) for agents: they inspect computers, delegate work to the cloud, and reach SQL Server and Miro |
| `packages/` | What the servers build on: loading skills, and registering a server with an agent |
| `scripts/` | Checks for the servers alone |
| `docs/adr/` | Decisions about the servers that code cannot show |

A library or a tool is one package. Its folders say where the code runs: `core/` anywhere, `browser/` in a page, `node/` on a computer, `commands/` from a shell. `schemas/` holds its file formats.

| You want to | Do this |
| --- | --- |
| See every game, experiment and shared tool | `npm run list` |
| Find a tool for a job, or run one | `npm run toolbox` |
| Look up the nouns that libraries, tools and servers share | Read [`GLOSSARY.md`](GLOSSARY.md) |
| Bring in a part that games share | Add a folder in `libraries/` with `module.json` and `package.json`, then `npm install`, `npm run generate`, `npm run check` |
| Build and test the MCP servers | `npm run check:servers` |
| Make a tool, or connect two | Copy `tools/command-runner/node/examples/` and follow `libraries/command-runtime/schemas/tool.schema.json` |
| Play or change a game | `npm start -- games/<name>` |
| Start a game or an experiment | `npm run new` |
| Add a picture, sound, model or font | Put it in the game, then `npm run record -- <file>` |
| Add code that somebody else wrote | Put it in `vendor/`, or where the engine keeps add-ons, with its license |
| Make a game you may sell one day | Start a private repository beside this one (see [Private games](#private-games)) |
| Teach the checks a new engine | Copy a folder in `tools/repository-checks/engines/`, change it, then `npm run generate` |
| End an experiment | Add `ending` to its `experiment.json`. [Its schema](experiments/experiment.schema.json) lists the four ways |

## Private games

A game that may be sold — or one you are not sure about — starts in its own private repository beside this one:

```sh
git init ../<name>
npm run new -- games/<name> --engine <engine> --may-be-sold yes --root ../<name>
npm run check -- --root ../<name>   # a fresh private repository has no hooks or CI yet
```

Link a shared library from a sibling checkout (run `npm ci` here first if needed). A `git pull` here updates the linked game; pin a version with `git worktree add ../tools-for-<game> <commit>` and link that worktree. Anyone cloning the private repository needs this repository beside it:

```sh
npm install ../tools/libraries/<part> --workspace games/<game>
```

Browser games linking a sibling checkout need `vite.config.ts` to allow the sibling path and avoid bundling two copies of `three`:

```ts
import { defineConfig, searchForWorkspaceRoot } from "vite";

export default defineConfig({
  resolve: { dedupe: ["three"] },
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), "../../../tools"] } },
});
```

Run shared tools from this repository (omit `--root`; pass game paths as `../<name>/...`):

```sh
npm run toolbox -- <tool> --game ../<name>/games/<game>
```

## History of the MCP servers

`servers/`, `packages/` and `scripts/` came from the repository [mcp-servers](https://github.com/melodic-software/mcp-servers). The tag `mcp-servers-history` keeps its commits, so `git log mcp-servers-history` and `git blame mcp-servers-history -- <file>` show what happened before the move.

## License

Everything here is under the [MIT license](LICENSE), except the fonts in `libraries/design-system/browser/theme/fonts/`, which stay under the SIL Open Font License 1.1. The full license texts lie beside the fonts.

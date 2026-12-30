# tools

This repository holds tools, libraries and MCP servers that more than one project or agent can use. Nothing in it knows a particular project. A part with only one user today may be here if it is free of that project. Games, experiments and project-specific code live in their own repositories. A free game gets its own public repository.

The servers connect AI agents to other programs through the Model Context Protocol (MCP).

```sh
npm ci            # installs the packages
npm run prepare   # installs the commit hook, which looks at files before they can leave this computer
npx playwright-core install chromium    # the browser that shared tools are tested with
npm run check     # looks at every file, checks types, tests the tools and servers
```

What it cannot do is printed as `NOT CHECKED`.

| Folder | Holds |
| --- | --- |
| `libraries/` | What tools, pages and games build on, such as controls, sliders for values, or a small web server |
| `tools/` | What people and agents start: they look at pages, make pictures or show choices. `tools/command-runner/` starts them |
| `tools/repository-checks/` | What looks at this repository |
| `servers/` | [MCP servers](servers/README.md) for agents: they inspect computers, delegate work to the cloud, and reach SQL Server and Miro |
| `packages/` | What the servers build on: loading skills, and registering a server with an agent |
| `scripts/` | Checks for the servers alone |
| `docs/adr/` | Decisions about the servers that code cannot show |

A library or a tool is one package. Its folders say where the code runs: `core/` anywhere, `browser/` in a page, `node/` on a computer, `commands/` from a shell. `schemas/` holds its file formats.

| You want to | Do this |
| --- | --- |
| See every library and tool | `npm run list` |
| Find a tool for a job, or run one | `npm run toolbox` |
| Look up the nouns that libraries, tools and servers share | Read [`GLOSSARY.md`](GLOSSARY.md) |
| Bring in a part that several projects share | Add a folder in `libraries/` with `module.json` and `package.json`, then `npm install`, `npm run generate`, `npm run check` |
| Build and test the MCP servers | `npm run check:servers` |
| Make a tool, or connect two | Copy `tools/command-runner/node/examples/` and follow `libraries/command-runtime/schemas/tool.schema.json` |
| Add a picture, sound, model or font | Put it beside the code that uses it, then `npm run record -- <file>` |
| Add code that somebody else wrote | Put it in `vendor/`, with its license |
| Start a game or an experiment | Give it its own repository. `npm run check` refuses it here |

## History of the MCP servers

`servers/`, `packages/` and `scripts/` came from the repository [mcp-servers](https://github.com/melodic-software/mcp-servers) at commit `605d3c8`. That repository keeps their earlier history: use `git log` and `git blame` in a clone of it.

## License

Everything here is under the [MIT license](LICENSE), except the fonts in `libraries/design-system/browser/theme/fonts/`, which stay under the SIL Open Font License 1.1. The full license texts lie beside the fonts.

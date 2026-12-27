# How tools fit together

One tool is two files side by side, in `commands/` of a tool or a library, or in an experiment:

- `<name>.tool.json`: what it does, takes and writes. The format is `./schemas/tool.schema.json`.
- `<name>.ts`: `export function run(given, { call, tell })`. It gets every argument and setting in one object and returns the answer. It may be `async`.

That is all. The command, its `--help` and `--json`, and the MCP tool are made from the first file. To start, copy a tool from [`node/examples/`](node/examples/): two small tools that share a format, with a setting that chooses between files.

A program that has a command line of its own needs neither. Write the command that starts it into `"start"` in the `module.json` of its tool or library. The toolbox then lists it under the name of that folder, hands on every word, and ends with its exit code. When the toolbox is stopped, the program is stopped too, and hears each signal once, so it can clean up. What it started and left running ends after it. It runs in a session of its own: it can read from the terminal and write to it, but cannot open `/dev/tty`. It is not offered over MCP. The toolbox reads only `"summary"` and `"start"` there, so another repository may describe its parts in its own way.

## Use a tool

```sh
npm run toolbox                          # lists every tool
npm run toolbox -- <name> --help         # what it takes, and which setting counts now
npm run --silent toolbox -- <name> ... --json    # only the answer, for the next program
npm run toolbox -- --root <folder>       # the tools of another repository
npm run toolbox -- mcp --help            # how an agent starts the same tools over MCP
```

With `npm run`, relative paths start at the top of this repository. `--beside <folder>` after `--root` names a repository whose tools and formats count too, so nobody needs a copy of them. Where both have a tool of one name, the one in `--root` counts.

| Exit code | Meaning |
| --- | --- |
| 0 | Done |
| 1 | The answer is no, or the tool failed and says why |
| 2 | The request was wrong. The message says what to do instead |
| 3 | Something is missing on this computer |

From code: `const { call } = await openToolbox(root, { beside })` from `node/tools.ts`, then `await call(name, given)`. The shell and MCP are two doors to the same `tools` and `call`, and a third door would use them too.

## Make one, or connect two

| Joint | Rule |
| --- | --- |
| Tool to tool | Never import one. Save an answer with `--save-to`, and give its path to the next tool. A tool that needs another while it works asks for it by name: `await call("pick-berries", { basket: path, color })`. |
| Files | Each starts with `format` and `version`. Its contract is a `schemas/<format>.schema.json` that fixes both with `const`, in a library, a tool or an experiment. It may point at other contracts, but may not contain itself. One of the repository named by `--beside` is pointed at by its web address, such as `https://raw.githubusercontent.com/melodic-software/games/main/libraries/tuning-values/schemas/values.schema.json`. It is read from the disk, never from the web. |
| Reading | `"reads": "basket/1"` on an argument takes a path. The file is checked, and `run` gets its content. `"reads": ["basket/2", "basket/1"]` takes older files too, and `run` looks at their `version`. |
| An argument that runs a command | Mark it `"shellOnly": true`. It works in a shell and from code, and is refused over MCP: there, whoever allows the tool would allow every command. A tool that needs such an argument is not offered over MCP at all. |
| A tool only for a shell | `"shellOnly": true` beside `"summary"` keeps the whole tool away from MCP. It is for a tool that is of no use without its news, such as one that keeps something open and says where. |
| Paths inside a file | Mark them `"path": true` in the contract. In the file they are written from its own folder, so a folder can move. `run` gets full paths and answers with full paths. |
| A part of a file | `lunch.json#/basket` gives a tool only that part, as a JSON Pointer. It must be a whole format of its own. |
| Settings | Tool, then repository, game (`--game <folder>`), person, command. The last one wins. The middle three are `settings.json` files, as in `./schemas/examples/settings.example.json`. The person's is in `~/.config/toolbox/`. |
| Adapters | `"adapters": "./makers"` on a setting takes the name of a file in that folder, and `run` gets that module. Adding a maker is adding a file. Those of another package are named as in an import, such as `"@melodic-software/browser-launcher/browsers"`: each one is a line in the `"exports"` of that package, and the `package.json` of the tool asks for it. |
| Pictures and other big files | Write them where an argument says, and answer with their paths. |
| Saying no | `"saysNo"` is a JSON Schema of an answer that means no, such as `{ "properties": { "passed": { "const": false } } }`. The answer is still given, and the exit code is 1. |
| Failing | Throw an error that says what to do next. Add `exitCode: 3` to it when something is missing on this computer. |
| News while it works | `tell({ format: "news", version: 1, id, name, at, from, text, … })`, for a tool that runs long, such as a page that somebody answers. Every tool uses [this one format](./schemas/tool-event.schema.json), and puts what is its own into `data`. A shell prints one line at once: the text, or with `--json` all of it, and then the answer in one line too. The tool also finishes when its listener has gone, such as `head`. MCP gets only the answer, and so does a tool that asked for this one. |
| Printing | Standard error only. Standard output belongs to the news and the answer. |

For the type of a format, import it from `./node/generated/<format>.ts` and run `npm run generate`. `npm run check` refuses a type that is older than its format.

To add a package, write its exact version into the `package.json` beside your tool, and run `npm install`.

Tools are found in `libraries/<name>/commands/`, `tools/<name>/commands/`, one folder deeper, and `experiments/<name>/`, also when such a folder is a link to another place. A tool with a mistake in its description, or in the contract of a format it uses, is named and left out, and the others still work. The names are on standard error, which an agent over MCP may not see. If a tool is missing there, run `npm run toolbox`. The list and MCP check every tool. A call checks only its own, and those it asks for help, so it starts faster.

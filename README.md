# tools

Shared tools, libraries, and [MCP servers](servers/README.md) free of project-specific code. A module, which is a library or a tool, may live here with only one user today if it is free of that project. Games, experiments, and project-specific code belong in their own repositories (a free game gets its own public repository).

Domain terms shared across libraries, tools, and servers are defined in [`GLOSSARY.md`](GLOSSARY.md).

```sh
npm ci
npm run prepare
npm run --script-shell=bash shared-files
npx playwright-core install chromium
npm run check
```

The third command fetches the [shared files](https://github.com/melodic-software/standards/blob/main/components/shared-files/README.md) that `shared-files.json` lists, from the checkout that the second one makes. The type check and `npm run build` need them. Run it again when `shared-files.json` changes. On Windows it needs Git Bash.

What could not be checked is printed as `NOT CHECKED`.

`npm run check` and CI look at every file. The commit hook looks only at what the staged files can affect, and the push hook only at what the files changed by the pushed branches can affect. Both print what they left out as `NOT CHECKED`. `npm run check -- --help` describes these modes.

[`repository-linter.json`](repository-linter.json) says which folders hold modules, and what the rules of the repository linter allow. Every rule runs unless the file turns it off. Its schema explains each setting and each rule.

## History of the MCP servers

`servers/`, `packages/` and `scripts/` came from [mcp-servers](https://github.com/melodic-software/mcp-servers) at commit `605d3c8`. Use `git log` and `git blame` in a clone of that repository for earlier history.

## License

Everything here is under the [MIT license](LICENSE), except the fonts in `libraries/design-system/browser/theme/fonts/`, which stay under the SIL Open Font License 1.1 (full license texts lie beside the fonts).

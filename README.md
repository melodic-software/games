# tools

Shared tools, libraries, and [MCP servers](servers/README.md) free of project-specific code. A part with only one user today may live here if it is free of that project. Games, experiments, and project-specific code belong in their own repositories (a free game gets its own public repository).

Domain terms shared across libraries, tools, and servers are defined in [`GLOSSARY.md`](GLOSSARY.md).

```sh
npm ci
npm run prepare
npx playwright-core install chromium
npm run check
```

Unrunnable checks are printed as `NOT CHECKED`.

## History of the MCP servers

`servers/`, `packages/` and `scripts/` came from [mcp-servers](https://github.com/melodic-software/mcp-servers) at commit `605d3c8`. Use `git log` and `git blame` in a clone of that repository for earlier history.

## License

Everything here is under the [MIT license](LICENSE), except the fonts in `libraries/design-system/browser/theme/fonts/`, which stay under the SIL Open Font License 1.1 (full license texts lie beside the fonts).

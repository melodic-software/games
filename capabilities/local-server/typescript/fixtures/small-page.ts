import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const name = "a-package";
const addon = `${name}/more/again.ts`;
const files = {
  "page/start.html": `<!doctype html>
<html lang="en">
  <head>
    <title>A small page</title>
    <link rel="icon" href="data:," />
    <script type="module" src="./start.ts"></script>
  </head>
  <body></body>
</html>
`,
  "page/inside/deep.html": `<!doctype html><title>Deeper</title><script type="module" src="./deep.ts"></script>`,
  "page/inside/deep.ts": "export {};\n",
  "page/start.ts": `import { doubled } from "${name}";
const { doubled: again } = await import(${JSON.stringify(addon)});
const kites: number = doubled(2);
await fetch("/kites", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ kites, isLoadedOnce: doubled === again }),
});
`,
  "package/package.json": "{}",
  "package/source/entry.ts": 'export { doubled } from "../doubled.ts";\n',
  "package/more/again.ts": 'export { doubled } from "../doubled.ts";\n',
  "package/doubled.ts": "export const doubled = (count: number): number => count * 2;\n",
};

/** Writes a page that needs a package and sends something. */
export function putSmallPage(home: string) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), content);
  }
  return {
    folder: join(home, "page"),
    start: "start.html",
    packages: {
      [name]: pathToFileURL(join(home, "package/source/entry.ts")).href,
      [addon]: pathToFileURL(join(home, "package/more/again.ts")).href,
    },
  };
}

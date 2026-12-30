import { join } from "node:path";

import { build } from "vite";

const browserFolder = join(import.meta.dirname, "..", "browser");

/** One script that needs nothing from outside: styles, letters and pictures are in it. */
export async function bundle(entry: string): Promise<string> {
  const built = await build({
    configFile: false,
    root: browserFolder,
    logLevel: "error",
    publicDir: false,
    // Why: the script has no address of its own. Whatever is not in it must not be looked for on the page.
    define: { "import.meta.url": JSON.stringify("https://tool.invalid/") },
    build: {
      write: false,
      target: "esnext",
      lib: {
        entry: join(browserFolder, entry),
        formats: ["iife"],
        name: "tool",
        fileName: "tool",
      },
    },
  });
  const [first] = [built].flat();
  if (!first || !("output" in first)) {
    throw new Error("The window was not built.");
  }
  return first.output[0].code;
}

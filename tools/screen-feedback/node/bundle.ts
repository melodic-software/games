import { join } from "node:path";

import { build, type InlineConfig, type PluginOption } from "vite";

const browserFolder = join(import.meta.dirname, "..", "browser");

const settingsFor = (entry: string): InlineConfig & { build: object } => ({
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

/** One script that needs nothing from outside: styles, letters and pictures are in it. */
export async function bundle(entry: string): Promise<string> {
  const [first] = [await build(settingsFor(entry))].flat();
  if (!first || !("output" in first)) {
    throw new Error("The window was not built.");
  }
  return first.output[0].code;
}

/**
 * The same script, and a new one each time a file in it is saved. It settles with the first one. A
 * later state that does not build is left out.
 */
export async function keepBundling(
  entry: string,
  hear: (script: string) => void,
  cleanUp: AsyncDisposableStack,
): Promise<void> {
  const first = Promise.withResolvers<void>();
  const handOver: PluginOption = {
    name: "hand-over",
    generateBundle(_options, output) {
      for (const file of Object.values(output)) {
        if (file.type === "chunk") {
          hear(file.code);
        }
      }
      first.resolve();
    },
  };
  const settings = settingsFor(entry);
  const watcher = await build({
    ...settings,
    plugins: [handOver],
    build: { ...settings.build, watch: { skipWrite: true } },
  });
  if (!("close" in watcher)) {
    throw new Error("The window was not built.");
  }
  cleanUp.defer(() => watcher.close());
  watcher.on("event", (event) => {
    if (event.code === "ERROR") {
      first.reject(event.error);
    }
  });
  await first.promise;
}

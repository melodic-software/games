import { join } from "node:path";

import { build, type InlineConfig, type PluginOption } from "vite";

import type { Names } from "../core/wire.ts";

const browserFolder = join(import.meta.dirname, "..", "browser");

const settingsFor = (entry: string, names: Names): InlineConfig & { build: object } => ({
  configFile: false,
  root: browserFolder,
  logLevel: "error",
  publicDir: false,
  // Why: the script has no address of its own. Whatever is not in it must not be looked for on the page.
  define: { "import.meta.url": JSON.stringify("https://tool.invalid/"), NAMES: names },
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
export async function bundle(entry: string, names: Names): Promise<string> {
  const [first] = [await build(settingsFor(entry, names))].flat();
  if (!first || !("output" in first)) {
    throw new Error("The window was not built.");
  }
  return first.output[0].code;
}

export interface Hears {
  readonly built: (script: string) => void;
  /** A later state does not build. */
  readonly failed: (mistake: string) => void;
}
interface BuildMistake {
  readonly message: string;
  readonly loc?: { readonly file?: string; readonly line: number };
}

/** The same script, and a new one each time a file in it is saved. It settles with the first one. */
export async function keepBundling(
  entry: string,
  names: Names,
  { built, failed }: Hears,
  cleanUp: AsyncDisposableStack,
): Promise<void> {
  const first = Promise.withResolvers<void>();
  const handOver: PluginOption = {
    name: "hand-over",
    generateBundle(_options, output) {
      for (const file of Object.values(output)) {
        if (file.type === "chunk") {
          built(file.code);
        }
      }
      first.resolve();
    },
  };
  const settings = settingsFor(entry, names);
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
      failed(describeMistake(event.error));
    }
  });
  await first.promise;
}

function describeMistake(error: Error & { readonly errors?: readonly BuildMistake[] }): string {
  const { message, loc }: BuildMistake = error.errors?.[0] ?? error;
  const [what] = message.split("\n");
  return loc?.file ? `${loc.file}:${loc.line} ${what}` : message;
}

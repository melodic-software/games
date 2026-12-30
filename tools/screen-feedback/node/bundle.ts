import { join } from "node:path";

import { build, type InlineConfig, type PluginOption } from "vite";

import type { Names } from "../core/wire.ts";

const browserFolder = join(import.meta.dirname, "..", "browser");

export interface Kind {
  readonly names?: Names;
  /** The name of the file with the tool. */
  readonly tool?: string;
  /** The name of the file that draws pictures of a page. */
  readonly picture?: string;
  readonly isModule?: boolean;
}
const nameOfLicenses = "licenses.md";

const settingsFor = (
  entry: string,
  { names, tool, picture, isModule = false }: Kind,
): InlineConfig & { build: object } => ({
  configFile: false,
  root: browserFolder,
  logLevel: "error",
  publicDir: false,
  // Why: the script has no address of its own. Whatever is not in it must not be looked for on the page.
  define: {
    "import.meta.url": JSON.stringify("https://tool.invalid/"),
    NAMES: names,
    TOOL: JSON.stringify(tool),
    PICTURE: JSON.stringify(picture),
  },
  build: {
    write: false,
    // Why: the browser that this program drives is always new. That of a visitor may not be.
    target: names ? "esnext" : "baseline-widely-available",
    license: names ? false : { fileName: nameOfLicenses },
    // Why: a page that is strict loads no other file.
    assetsInlineLimit: () => true,
    // Why: a module of a library would otherwise keep its spaces.
    rolldownOptions: { output: { codeSplitting: false, minify: true } },
    lib: {
      entry: join(browserFolder, entry),
      formats: [isModule ? "es" : "iife"],
      name: "tool",
      fileName: "tool",
    },
  },
});

// Why: a browser reads a script in the encoding of its page, and a page may state none.
const withPlainLetters = (code: string): string =>
  code.replace(
    /[^\0-\x7f]/g,
    (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

export interface Bundle {
  /** Styles, letters and pictures are in it. */
  readonly code: string;
  /** Of the packages in it, in Markdown. */
  readonly licenses: string;
}
export async function bundleWithLicenses(entry: string, kind: Kind = {}): Promise<Bundle> {
  const [first] = [await build(settingsFor(entry, kind))].flat();
  if (!first || !("output" in first)) {
    throw new Error("The window was not built.");
  }
  const [script, ...others] = first.output;
  const licenses = others.find(({ fileName }) => fileName === nameOfLicenses);
  return {
    code: withPlainLetters(script.code),
    licenses: licenses?.type === "asset" ? String(licenses.source) : "",
  };
}
/** One script that needs nothing from outside. */
export const bundle = async (entry: string, kind?: Kind): Promise<string> =>
  (await bundleWithLicenses(entry, kind)).code;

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
  const settings = settingsFor(entry, { names });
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

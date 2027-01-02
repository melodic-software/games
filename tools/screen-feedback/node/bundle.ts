import { join } from "node:path";

import standaloneCode from "ajv/dist/standalone/index.js";
import { build, type InlineConfig, type PluginOption } from "vite";

import { checker, fitsSchema } from "../core/check-request-schema.ts";
import type { Names } from "../core/wire.ts";

const browserFolder = join(import.meta.dirname, "..", "browser");

export interface Kind {
  readonly names?: Names;
  readonly tool?: string;
  readonly picture?: string;
  readonly files?: string;
  readonly isModule?: boolean;
}
const nameOfLicenses = "licenses.md";

const compiledAhead: PluginOption = {
  name: "compiled-ahead",
  load: (id) =>
    id.endsWith("/core/check-request-schema.ts")
      ? `${standaloneCode(checker, fitsSchema)}\nexport const fitsSchema = validate;`
      : undefined,
};

const settingsFor = (
  entry: string,
  { names, tool, picture, files, isModule = false }: Kind,
): InlineConfig & { build: object } => ({
  configFile: false,
  root: browserFolder,
  logLevel: "error",
  publicDir: false,
  plugins: [compiledAhead],
  define: {
    "import.meta.url": JSON.stringify("https://tool.invalid/"),
    NAMES: names,
    TOOL: JSON.stringify(tool),
    PICTURE: JSON.stringify(picture),
    FILES: JSON.stringify(files),
  },
  build: {
    write: false,
    target: names ? "esnext" : "baseline-widely-available",
    license: names ? false : { fileName: nameOfLicenses },
    assetsInlineLimit: () => true,
    rolldownOptions: { output: { codeSplitting: false, minify: true } },
    lib: {
      entry: join(browserFolder, entry),
      formats: [isModule ? "es" : "iife"],
      name: "tool",
      fileName: "tool",
    },
  },
});

const withPlainLetters = (code: string): string =>
  code.replace(
    /[^\0-\x7f]/g,
    (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

export interface Bundle {
  readonly code: string;
  readonly licenses: string;
}
export async function bundleWithLicenses(entry: string, kind: Kind = {}): Promise<Bundle> {
  const [first] = [await build(settingsFor(entry, kind)).catch(throwMistake)].flat();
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
export const bundle = async (entry: string, kind?: Kind): Promise<string> =>
  (await bundleWithLicenses(entry, kind)).code;

export interface Hears {
  readonly built: (script: string) => void;
  readonly failed: (mistake: string) => void;
}
interface BuildMistake {
  readonly message: string;
  readonly loc?: { readonly file?: string; readonly line: number };
}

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
    plugins: [settings.plugins, handOver],
    build: { ...settings.build, watch: { skipWrite: true } },
  });
  if (!("close" in watcher)) {
    throw new Error("The window was not built.");
  }
  cleanUp.defer(() => watcher.close());
  watcher.on("event", (event) => {
    if (event.code === "ERROR") {
      const mistake = describeMistake(event.error);
      first.reject(new Error(mistake, { cause: event.error }));
      failed(mistake);
    }
  });
  await first.promise;
}

function throwMistake(error: Error): never {
  throw new Error(describeMistake(error), { cause: error });
}
function describeMistake(error: Error & { readonly errors?: readonly BuildMistake[] }): string {
  const { message, loc }: BuildMistake = error.errors?.[0] ?? error;
  const [what] = message.split("\n");
  return loc?.file ? `${loc.file}:${loc.line} ${what}` : message;
}

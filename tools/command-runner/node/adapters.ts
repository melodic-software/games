import { readFileSync, realpathSync } from "node:fs";
import { createRequire, findPackageJSON } from "node:module";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import { findIn } from "./schema-validation.ts";

export interface Adapters {
  readonly names: readonly string[];
  readonly load: (name: string) => unknown;
}

/**
 * The files of a folder beside a card, such as "./makers", or what another package offers below an
 * address, such as "@melodic-software/browser-launcher/browsers". Node finds that package from the
 * card, as it does for an import, and opens only what stands in its "exports".
 */
export function adaptersAt(folder: string, home: string): Adapters {
  const here = join(realpathSync(folder), "/");
  const require = createRequire(here);
  const files = home.startsWith(".") ? findIn(join(here, home), "*.ts") : doorsBelow(home, here);
  return {
    names: files
      .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
      .map((path) => basename(path, ".ts")),
    load: (name) => require(`${home}/${name}.ts`),
  };
}

function doorsBelow(address: string, from: string): string[] {
  const manifest = findPackageJSON(address, pathToFileURL(from)) ?? "";
  const { name, exports: doors = {} } = JSON.parse(readFileSync(manifest, "utf8"));
  const start = `.${address.slice(name.length)}/`;
  return Object.keys(doors)
    .filter((door) => door.startsWith(start) && !door.slice(start.length).includes("/"))
    .sort((one, other) => one.localeCompare(other, "en"));
}

import { globSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Maker } from "./provider.ts";

export {
  type Doors,
  type Made,
  type Maker,
  type MakerSettings,
  MissingHere,
  type Order,
  OutOfUsage,
} from "./provider.ts";
export { askMaker, headlineFor, refuseBlind } from "./request-image.ts";

const folder = join(import.meta.dirname, "providers");

/** Every maker that --makers knows as well, by the name of its file. */
export const makerNames = (): string[] =>
  globSync("*.ts", { cwd: folder, exclude: ["*.test.ts"] })
    .map((file) => basename(file, ".ts"))
    .sort();

export async function makerNamed(name: string): Promise<Maker> {
  if (!makerNames().includes(name)) {
    throw new Error(`There is no maker ${name}. Choose from: ${makerNames().join(", ")}.`);
  }
  return import(pathToFileURL(join(folder, `${name}.ts`)).href);
}

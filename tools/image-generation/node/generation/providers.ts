import { globSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import type { ImageGenerator } from "./provider.ts";

export {
  type Doors,
  type GeneratorSettings,
  type ImageGenerator,
  type Made,
  MissingHere,
  type Order,
  OutOfUsage,
} from "./provider.ts";
export { askGenerator, headlineFor, refuseBlind } from "./request-image.ts";

const folder = join(import.meta.dirname, "providers");

/** Every generator that --generators knows as well, by the name of its file. */
export const generatorNames = (): string[] =>
  globSync("*.ts", { cwd: folder, exclude: ["*.test.ts"] })
    .map((file) => basename(file, ".ts"))
    .sort();

export async function generatorNamed(name: string): Promise<ImageGenerator> {
  if (!generatorNames().includes(name)) {
    throw new Error(`There is no generator ${name}. Choose from: ${generatorNames().join(", ")}.`);
  }
  return import(pathToFileURL(join(folder, `${name}.ts`)).href);
}

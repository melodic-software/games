import { copyFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { openFormats } from "@melodic-software/command-runtime";
import { withTodaysNames } from "@melodic-software/command-runtime/format-names.ts";

import { writeWhole } from "../atomic-write.ts";
import { jsonFrom } from "../json-from.ts";
import { pickOfToday, rankingOfToday, roundOfToday } from "./upgrade-formats.ts";

const conversions = new Map<unknown, [name: string, convert: (kept: never) => object]>([
  ["image-brief", ["image-brief/1", withTodaysNames]],
  ["image-pick", ["image-pick/2", pickOfToday]],
  ["image-ranking", ["image-ranking/3", rankingOfToday]],
  ["image-round", ["image-round/3", roundOfToday]],
]);

const [backup, ...folders] = process.argv.slice(2);
if (!backup || folders.length === 0) {
  throw new Error(
    "Use, in the folder of the repository: node convert-files.ts <new folder for the originals> <folder>...",
  );
}
const formats = await openFormats(process.cwd(), { checksEach: false });
const counts = { converted: 0, current: 0, refused: 0 };

for (const folder of folders) {
  for (const name of readdirSync(folder, { encoding: "utf8", recursive: true })) {
    if (!name.endsWith(".json")) {
      continue;
    }
    const path = resolve(folder, name);
    const text = readFileSync(path, "utf8");
    const kept = jsonFrom(text);
    const [format, convert] = conversions.get(withTodaysNames(kept)?.["format"]) ?? [];
    if (!kept || !format || !convert) {
      continue;
    }
    try {
      const converted = convert(kept as never);
      formats.check(JSON.parse(JSON.stringify(converted)), format, path);
      if (`${kept["format"]}/${kept["version"]}` === format) {
        counts.current += 1;
        continue;
      }
      const original = join(backup, path);
      mkdirSync(dirname(original), { recursive: true });
      copyFileSync(path, original);
      writeWhole(path, converted);
      counts.converted += 1;
    } catch (error) {
      counts.refused += 1;
      console.error(`${path}: ${(error as Error).message}`);
    }
  }
}
console.error(JSON.stringify(counts));

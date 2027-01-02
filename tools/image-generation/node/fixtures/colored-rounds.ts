import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { ImageRound } from "../generated/image-round.ts";
import { scratch } from "./only-programs.ts";

const example: ImageRound = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../schemas/examples/image-round.example.json"),
    "utf8",
  ),
);

/** A new round with one picture by each generator, each a plain color. */
export function coloredRound(
  name: string,
  generators: Readonly<Record<string, string>>,
  kind = "place",
): ImageRound {
  const folder = join(scratch, "rounds", name);
  mkdirSync(folder, { recursive: true });
  const pictures = Object.entries(generators).map(([generator, color]) => {
    const file = join(folder, `${generator}.svg`);
    const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${color}"/></svg>`;
    writeFileSync(file, drawing);
    return { ...example.pictures[0], generator, file } as ImageRound["pictures"][number];
  });
  const brief = { ...example.brief, name: name.replace(/-\d+$/, ""), kind };
  return { ...example, name, brief, pictures };
}

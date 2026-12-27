import { existsSync } from "node:fs";

import type { PictureRound } from "./generated/picture-round.ts";
import { refuseTooMany } from "./round-file.ts";

/** The rounds that have a picture. Refuses what a page could not show, or could not keep an answer about. */
export function roundsToShow(rounds: readonly PictureRound[]): PictureRound[] {
  const filled = rounds.filter(({ pictures }) => pictures.length > 0);
  if (filled.length === 0) {
    throw new Error("None of these rounds has a picture.");
  }
  for (const { name, pictures } of filled) {
    refuseTooMany(name, pictures.length);
  }
  const names = filled.map(({ name }) => name);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice) {
    throw new Error(`Two rounds are called ${twice}, so they would share one file. Leave one out.`);
  }
  const lost = filled.flatMap(({ pictures }) => pictures).find(({ file }) => !existsSync(file));
  if (lost) {
    throw new Error(`There is no picture ${lost.file}.`);
  }
  return filled;
}

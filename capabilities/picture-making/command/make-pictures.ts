import { rm } from "node:fs/promises";
import { join } from "node:path";

import type { PictureBrief } from "./generated/picture-brief.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import { type Doors, type Maker, type MakerSettings, MissingHere, OutOfUsage } from "./maker.ts";
import { askMaker, headlineFor, refuseUnreadable } from "./one-ask.ts";
import { claimFolder, openRound, refuseTooMany } from "./round-file.ts";

interface Given extends MakerSettings {
  readonly brief: PictureBrief;
  readonly folder: string;
  readonly references?: readonly string[];
  readonly makers: readonly Maker[];
  readonly picturesEach: number;
  readonly patience: number;
}
interface Ask {
  readonly maker: Maker;
  readonly pathWithoutEnding: string;
}

export async function run(given: Given, doors: Doors): Promise<PictureRound> {
  const { brief, folder, references = [], makers, picturesEach, patience } = given;
  refuseTooMany(brief.name, makers.length * picturesEach);
  await refuseUnreadable(references);
  const name = await claimFolder(folder, brief.name);
  const roundFolder = join(folder, name);
  const round = openRound(roundFolder, {
    format: "picture-round",
    version: 2,
    name,
    brief,
    ...(references.length > 0 ? { references: [...references] } : {}),
  });
  const asks = makers.flatMap((maker) =>
    Array.from({ length: picturesEach }, (_none, index): Ask => {
      const file = index === 0 ? maker.name : `${maker.name}-${index + 1}`;
      return { maker, pathWithoutEnding: join(roundFolder, file) };
    }),
  );
  const names = makers.map((maker) => maker.name).join(", ");
  console.error(`Asking ${names} for ${name}. This takes a few minutes.`);
  const errors: Error[] = [];

  async function askFor({ maker, pathWithoutEnding }: Ask, place: number): Promise<void> {
    const { words, shape } = brief;
    const claimPlace = () => Promise.resolve(pathWithoutEnding);
    const ask = { maker, words, shape, references, settings: given, patience, claimPlace };
    try {
      round.add(place, (await askMaker(ask, doors)).picture);
    } catch (thrown) {
      const error = thrown as Error;
      errors.push(error);
      const outOfUsage = error instanceof OutOfUsage;
      const isNew = round.miss(place, { maker: maker.name, why: error.message, outOfUsage });
      if (isNew) {
        console.error(`\n${headlineFor(maker.name, error)} ${error.message}\n`);
      }
    }
  }
  await Promise.all(asks.map(askFor));
  const made = round.now();
  const { pictures, missing } = made;
  if (pictures.length === 0) {
    await rm(roundFolder, { recursive: true });
    const reasons = missing.map(({ maker, why }) => `${maker}: ${why}`).join("\n");
    const isAllMissing = errors.every((error) => error instanceof MissingHere);
    throw new (isAllMissing ? MissingHere : Error)(`No maker gave a picture.\n${reasons}`);
  }
  return made;
}

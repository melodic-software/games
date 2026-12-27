import { rm } from "node:fs/promises";
import { join } from "node:path";

import { claimFolder, openRound, refuseTooMany } from "../candidates/round-file.ts";
import type { PictureBrief } from "../generated/image-brief.ts";
import type { PictureRound } from "../generated/image-round.ts";
import { type Doors, type Maker, type MakerSettings, MissingHere, OutOfUsage } from "./provider.ts";
import { askMaker, headlineFor, refuseUnreadable } from "./request-image.ts";

export interface RoundSettings extends MakerSettings {
  readonly makers: readonly Maker[];
  readonly picturesEach: number;
  readonly patience: number;
}
interface Wanted extends RoundSettings {
  readonly brief: PictureBrief;
  readonly folder: string;
  readonly references?: readonly string[];
  readonly combines?: PictureRound["combines"];
}
interface Ask {
  readonly maker: Maker;
  readonly pathWithoutEnding: string;
}

/** Asks every maker for the same picture at once, and keeps what they give as a new round. */
export async function askRound(wanted: Wanted, doors: Doors): Promise<PictureRound> {
  const { brief, folder, references = [], combines, makers, picturesEach, patience } = wanted;
  refuseTooMany(brief.name, makers.length * picturesEach);
  await refuseUnreadable(references);
  const name = await claimFolder(folder, brief.name);
  const roundFolder = join(folder, name);
  const round = openRound(roundFolder, {
    format: "picture-round",
    version: 2,
    name,
    brief,
    ...(combines && { combines }),
    ...(references.length > 0 && { references: [...references] }),
  });
  const words = combines?.words ?? brief.words;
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
    const claimPlace = () => Promise.resolve(pathWithoutEnding);
    const { shape } = brief;
    const ask = { maker, words, shape, references, settings: wanted, patience, claimPlace };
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

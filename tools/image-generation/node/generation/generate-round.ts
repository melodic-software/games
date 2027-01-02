import { rm } from "node:fs/promises";
import { join } from "node:path";

import { claimFolder, openRound, refuseTooMany } from "../candidates/round-file.ts";
import type { ImageBrief } from "../generated/image-brief.ts";
import type { ImageRound } from "../generated/image-round.ts";
import {
  type Doors,
  type GeneratorSettings,
  type ImageGenerator,
  MissingHere,
  OutOfUsage,
} from "./provider.ts";
import { askGenerator, headlineFor, refuseUnreadable } from "./request-image.ts";

export interface RoundSettings extends GeneratorSettings {
  readonly generators: readonly ImageGenerator[];
  readonly picturesEach: number;
  readonly patience: number;
}
interface Wanted extends RoundSettings {
  readonly brief: ImageBrief;
  readonly folder: string;
  readonly references?: readonly string[];
  readonly combines?: ImageRound["combines"];
}
interface Ask {
  readonly generator: ImageGenerator;
  readonly pathWithoutEnding: string;
}

/** Asks every generator for the same picture at once, and keeps what they give as a new round. */
export async function askRound(wanted: Wanted, doors: Doors): Promise<ImageRound> {
  const { brief, folder, references = [], combines, generators, picturesEach, patience } = wanted;
  refuseTooMany(brief.name, generators.length * picturesEach);
  await refuseUnreadable(references);
  const name = await claimFolder(folder, brief.name);
  const roundFolder = join(folder, name);
  const round = openRound(roundFolder, {
    format: "image-round",
    version: 3,
    name,
    brief,
    ...(combines && { combines }),
    ...(references.length > 0 && { references: [...references] }),
  });
  const words = combines?.words ?? brief.words;
  const asks = generators.flatMap((generator) =>
    Array.from({ length: picturesEach }, (_none, index): Ask => {
      const file = index === 0 ? generator.name : `${generator.name}-${index + 1}`;
      return { generator, pathWithoutEnding: join(roundFolder, file) };
    }),
  );
  const names = generators.map((generator) => generator.name).join(", ");
  console.error(`Asking ${names} for ${name}. This takes a few minutes.`);
  const errors: Error[] = [];

  async function askFor({ generator, pathWithoutEnding }: Ask, place: number): Promise<void> {
    const claimPlace = () => Promise.resolve(pathWithoutEnding);
    const { shape } = brief;
    const ask = { generator, words, shape, references, settings: wanted, patience, claimPlace };
    try {
      round.add(place, (await askGenerator(ask, doors)).picture);
    } catch (thrown) {
      const error = thrown as Error;
      errors.push(error);
      const outOfUsage = error instanceof OutOfUsage;
      const isNew = round.miss(place, {
        generator: generator.name,
        why: error.message,
        outOfUsage,
      });
      if (isNew) {
        console.error(`\n${headlineFor(generator.name, error)} ${error.message}\n`);
      }
    }
  }
  await Promise.all(asks.map(askFor));
  const made = round.now();
  const { pictures, missing } = made;
  if (pictures.length === 0) {
    await rm(roundFolder, { recursive: true });
    const reasons = missing.map(({ generator, why }) => `${generator}: ${why}`).join("\n");
    const isAllMissing = errors.every((error) => error instanceof MissingHere);
    throw new (isAllMissing ? MissingHere : Error)(`No generator gave a picture.\n${reasons}`);
  }
  return made;
}

import { constants } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

import { imageSizeFromFile } from "image-size/fromFile";

import type { PictureBrief } from "./generated/picture-brief.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import { type Doors, type Maker, MissingHere, OutOfUsage } from "./maker.ts";
import { claimFolder, openRound, type Picture, refuseTooMany } from "./round-file.ts";

interface Given {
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

const cannotLook = ({ looksAt }: Maker, pictures: number): string =>
  `It cannot look at ${pictures === 1 ? "a picture" : `${pictures} pictures`}, only at ${looksAt}. It was not asked.`;

async function askMaker(
  { maker, pathWithoutEnding }: Ask,
  given: Given,
  doors: Doors,
): Promise<Picture> {
  const { brief, references = [], patience } = given;
  if (references.length > maker.looksAt) {
    throw new Error(cannotLook(maker, references.length));
  }
  const { words, shape } = brief;
  const workFolder = await mkdtemp(join(tmpdir(), "picture-"));
  const signal = AbortSignal.timeout(patience * 1000);
  const keep = async (path: string): Promise<string> => {
    const kept = `${pathWithoutEnding}${extname(path)}`;
    await copyFile(path, kept, constants.COPYFILE_EXCL);
    return kept;
  };
  const started = Date.now();
  try {
    const order = { words, shape, references, workFolder, signal };
    const { file, source, origin, terms } = await maker.make(order, doors);
    const { width, height } = await imageSizeFromFile(file);
    return {
      maker: maker.name,
      file: await keep(file),
      ...(source ? { source: await keep(source) } : {}),
      width,
      height,
      origin,
      terms,
      seconds: Math.round((Date.now() - started) / 1000),
    };
  } catch (error) {
    throw signal.aborted
      ? new Error(`It gave nothing within ${patience} seconds, and was stopped.`, { cause: error })
      : error;
  } finally {
    await rm(workFolder, { recursive: true, force: true });
  }
}

function headlineFor(maker: string, error: Error): string {
  if (error instanceof OutOfUsage) {
    return `!!! ${maker.toUpperCase()} IS OUT OF USAGE !!!`;
  }
  return error instanceof MissingHere ? `Going on without ${maker}.` : `${maker} failed.`;
}

async function refuseUnreadable(references: readonly string[]): Promise<void> {
  for (const path of references) {
    try {
      await imageSizeFromFile(path);
    } catch (error) {
      const why = (error as Error).message;
      throw new Error(`The reference ${path} cannot be read as a picture: ${why}`, {
        cause: error,
      });
    }
  }
}

export async function run(given: Given, doors: Doors): Promise<PictureRound> {
  const { brief, folder, references = [], makers, picturesEach } = given;
  refuseTooMany(brief.name, makers.length * picturesEach);
  await refuseUnreadable(references);
  const name = await claimFolder(folder, brief.name);
  const roundFolder = join(folder, name);
  const facts = { format: "picture-round", version: 2, name, brief } as const;
  const round = openRound(roundFolder, {
    ...facts,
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

  async function askFor(ask: Ask, place: number): Promise<void> {
    try {
      round.add(place, await askMaker(ask, given, doors));
    } catch (thrown) {
      const error = thrown as Error;
      const maker = ask.maker.name;
      errors.push(error);
      const outOfUsage = error instanceof OutOfUsage;
      const isNew = round.miss({ maker, why: error.message, outOfUsage });
      if (isNew) {
        console.error(`\n${headlineFor(maker, error)} ${error.message}\n`);
      }
    }
  }
  await Promise.all(asks.map(askFor));
  const { pictures, missing } = round.now();
  if (pictures.length === 0) {
    await rm(roundFolder, { recursive: true });
    const reasons = missing.map(({ maker, why }) => `${maker}: ${why}`).join("\n");
    const isAllMissing = errors.every((error) => error instanceof MissingHere);
    throw new (isAllMissing ? MissingHere : Error)(`No maker gave a picture.\n${reasons}`);
  }
  return round.now();
}

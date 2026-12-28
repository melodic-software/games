import { constants } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

import { imageSizeFromFile } from "image-size/fromFile";

import type { Picture } from "../candidates/round-file.ts";
import {
  type Doors,
  type Maker,
  type MakerSettings,
  MissingHere,
  millisecondsPerSecond,
  type Order,
  OutOfUsage,
} from "./provider.ts";

interface Ask extends Pick<Order, "words" | "shape" | "references"> {
  readonly maker: Maker;
  readonly settings: MakerSettings;
  readonly patience: number;
  readonly claimPlace: () => Promise<string>;
}
interface Answer {
  readonly picture: Picture;
  readonly weekLeft?: number;
}

/** Undefined when the maker is to choose itself. */
export const modelFor = ({ name }: Maker, { models }: MakerSettings): string | undefined =>
  Object.hasOwn(models, name) ? models[name] : undefined;

/** Total seconds allowed for a maker, scaling per pass for multi-pass makers. */
export const patienceFor = (maker: Maker, patience: number, settings: MakerSettings): number =>
  patience * (maker.passesFor ? Math.max(1, maker.passesFor(settings)) : 1);

export function refuseBlind({ looksAt }: Maker, pictures: number): void {
  if (pictures > looksAt) {
    throw new Error(
      `It cannot look at ${pictures === 1 ? "a picture" : `${pictures} pictures`}, only at ${looksAt}. It was not asked.`,
    );
  }
}

export async function refuseUnreadable(references: readonly string[]): Promise<void> {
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

const copiesOf = (references: readonly string[], folder: string): Promise<string[]> =>
  Promise.all(
    references.map(async (path, index) => {
      const copy = join(folder, `image-${index + 1}${extname(path)}`);
      await copyFile(path, copy);
      return copy;
    }),
  );

/** Asks one maker for one picture, and never replaces a file. */
export async function askMaker(ask: Ask, doors: Doors): Promise<Answer> {
  const { maker, words, shape, patience, claimPlace } = ask;
  const { weekMustStay, forget, looks } = ask.settings;
  refuseBlind(maker, ask.references.length);
  const model = modelFor(maker, ask.settings);
  const workFolder = await mkdtemp(join(tmpdir(), "picture-"));
  const limit = patienceFor(maker, patience, ask.settings);
  const started = Date.now();
  const deadline = started + limit * millisecondsPerSecond;
  const signal = AbortSignal.timeout(limit * millisecondsPerSecond);
  try {
    const references = await copiesOf(ask.references, workFolder);
    const asked = {
      words,
      shape,
      references,
      weekMustStay,
      forget,
      looks,
      workFolder,
      signal,
      deadline,
    };
    const order: Order = { ...asked, ...(model ? { model } : {}) };
    const { file, source, origin, terms, weekLeft } = await maker.make(order, doors);
    const { width, height } = await imageSizeFromFile(file);
    const seconds = Math.round((Date.now() - started) / millisecondsPerSecond);
    const place = await claimPlace();
    const keep = async (path: string): Promise<string> => {
      const kept = `${place}${extname(path)}`;
      await copyFile(path, kept, constants.COPYFILE_EXCL);
      return kept;
    };
    const picture = {
      maker: maker.name,
      file: await keep(file),
      ...(source ? { source: await keep(source) } : {}),
      width,
      height,
      origin,
      terms,
      seconds,
    };
    return { picture, ...(weekLeft === undefined ? {} : { weekLeft }) };
  } catch (error) {
    throw signal.aborted
      ? new Error(`It gave nothing within ${limit} seconds, and was stopped.`, { cause: error })
      : error;
  } finally {
    await rm(workFolder, { recursive: true, force: true });
  }
}

export function headlineFor(maker: string, error: Error): string {
  if (error instanceof OutOfUsage) {
    return `!!! ${maker.toUpperCase()} IS OUT OF USAGE !!!`;
  }
  return error instanceof MissingHere ? `Going on without ${maker}.` : `${maker} failed.`;
}

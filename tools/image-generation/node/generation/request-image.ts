import { constants } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

import { imageSizeFromFile } from "image-size/fromFile";

import type { Picture } from "../candidates/round-file.ts";
import {
  type Doors,
  type GeneratorSettings,
  type ImageGenerator,
  MissingHere,
  millisecondsPerSecond,
  type Order,
  OutOfUsage,
} from "./provider.ts";

interface Ask extends Pick<Order, "words" | "shape" | "references"> {
  readonly generator: ImageGenerator;
  readonly settings: GeneratorSettings;
  readonly patience: number;
  readonly claimPlace: () => Promise<string>;
}
interface Answer {
  readonly picture: Picture;
}

const modelFor = ({ name }: ImageGenerator, { models }: GeneratorSettings): string | undefined =>
  Object.hasOwn(models, name) ? models[name] : undefined;

/** Total seconds allowed for a generator, scaling per pass for multi-pass generators. */
export const patienceFor = (
  generator: ImageGenerator,
  patience: number,
  settings: GeneratorSettings,
): number => patience * (generator.passesFor ? Math.max(1, generator.passesFor(settings)) : 1);

export function refuseBlind({ looksAt }: ImageGenerator, pictures: number): void {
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

/** Asks one generator for one picture, and never replaces a file. */
export async function askGenerator(ask: Ask, doors: Doors): Promise<Answer> {
  const { generator, words, shape, patience, claimPlace } = ask;
  const { weekMustStay, forget, looks } = ask.settings;
  refuseBlind(generator, ask.references.length);
  const model = modelFor(generator, ask.settings);
  const workFolder = await mkdtemp(join(tmpdir(), "picture-"));
  const limit = patienceFor(generator, patience, ask.settings);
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
    const { file, source, origin, terms } = await generator.make(order, doors);
    const { width, height } = await imageSizeFromFile(file);
    const seconds = Math.round((Date.now() - started) / millisecondsPerSecond);
    const place = await claimPlace();
    const keep = async (path: string): Promise<string> => {
      const kept = `${place}${extname(path)}`;
      await copyFile(path, kept, constants.COPYFILE_EXCL);
      return kept;
    };
    const picture = {
      generator: generator.name,
      file: await keep(file),
      ...(source ? { source: await keep(source) } : {}),
      width,
      height,
      origin,
      terms,
      seconds,
    };
    return { picture };
  } catch (error) {
    throw signal.aborted
      ? new Error(`It gave nothing within ${limit} seconds, and was stopped.`, { cause: error })
      : error;
  } finally {
    await rm(workFolder, { recursive: true, force: true });
  }
}

export function headlineFor(generator: string, error: Error): string {
  if (error instanceof OutOfUsage) {
    return `!!! ${generator.toUpperCase()} IS OUT OF USAGE !!!`;
  }
  return error instanceof MissingHere ? `Going on without ${generator}.` : `${generator} failed.`;
}

import { mkdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { withTodaysNames } from "@melodic-software/command-runtime/format-names.ts";

import { mostPictures } from "../../browser/review/messages.ts";
import { writeWhole } from "../atomic-write.ts";
import type { ImageRound } from "../generated/image-round.ts";

export type Picture = ImageRound["pictures"][number];
type Missing = ImageRound["missing"][number];

export function refuseTooMany(name: string, pictures: number): void {
  if (pictures > mostPictures) {
    throw new Error(
      `${name} has ${pictures} pictures, but a round can have only ${mostPictures}, one for each number key. Ask fewer generators, or each for fewer pictures.`,
    );
  }
}

/** Making a folder fails when it exists, so no round ever replaces another. */
export async function claimFolder(folder: string, name: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  for (let number = 1; ; number += 1) {
    try {
      await mkdir(join(folder, `${name}-${number}`));
      return `${name}-${number}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
    }
  }
}

function withRelativePaths(round: ImageRound, folder: string): ImageRound {
  const from = (path: string): string => relative(folder, path);
  const { references, pictures } = round;
  return {
    ...round,
    ...(references && { references: references.map(from) }),
    pictures: pictures.map(({ source, ...picture }) => ({
      ...picture,
      file: from(picture.file),
      ...(source && { source: from(source) }),
    })),
  };
}

type Facts = Omit<ImageRound, "pictures" | "missing"> & { readonly pictures?: readonly Picture[] };

/** Saves the round after every answer, so that a stop loses no picture that is there. Takes and gives full paths. */
export function openRound(folder: string, { pictures: before = [], ...facts }: Facts) {
  const today = withTodaysNames(facts);
  const pictures = new Map(before.map((picture, index) => [index - before.length, picture]));
  const missing: { readonly place: number; readonly one: Missing }[] = [];

  const now = (): ImageRound => ({
    ...today,
    pictures: [...pictures].sort(([a], [b]) => a - b).map(([, picture]) => picture),
    missing: missing.toSorted((a, b) => a.place - b.place).map(({ one }) => one),
  });
  const save = (): void => writeWhole(join(folder, "round.json"), withRelativePaths(now(), folder));

  save();
  return {
    now,
    add(place: number, picture: Picture): void {
      pictures.set(place, picture);
      save();
    },
    miss(place: number, one: Missing): boolean {
      const isKnown = missing.some((other) => isDeepStrictEqual(other.one, one));
      if (!isKnown) {
        missing.push({ place, one });
        save();
      }
      return !isKnown;
    },
  };
}

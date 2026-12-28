import { createHash } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { writeWhole } from "../atomic-write.ts";
import type { Picture } from "../candidates/round-file.ts";
import type { MultiViewAttempts } from "../generated/multi-view-attempts.ts";
import { MissingHere, OutOfUsage } from "../generation/provider.ts";
import type { ViewPlan } from "./view-plan.ts";

export type MultiViewAttempt = MultiViewAttempts["tries"][number];
type Asked = Omit<MultiViewAttempt, "format" | "version" | "at" | "pictures" | "made" | "why"> &
  Pick<ViewPlan, "pictures">;

const sha256Of = async (file: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");

async function takenNumbers(folder: string, view: string): Promise<number[]> {
  const start = `${view}.try-`;
  const numbers = (await readdir(folder))
    .filter((file) => file.startsWith(start))
    .map((file) => Number.parseInt(file.slice(start.length), 10));
  return [...new Set(numbers)].filter((number) => number > 0);
}

function forFile(card: MultiViewAttempt, folder: string): MultiViewAttempt {
  const from = (path: string): string => relative(folder, path);
  const { pictures, made } = card;
  return {
    ...card,
    pictures: pictures.map((picture) => ({ ...picture, file: from(picture.file) })),
    ...(made && {
      made: {
        ...made,
        picture: {
          ...made.picture,
          file: from(made.picture.file),
          ...(made.picture.source && { source: from(made.picture.source) }),
        },
      },
    }),
  };
}

const isTaken = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "EEXIST";

/** The files of one attempt. Takes and gives full paths. */
export async function beginAttempt(folder: string, asked: Asked) {
  const { view } = asked;
  const card: MultiViewAttempt = {
    format: "multi-view-attempt",
    version: 1,
    ...asked,
    pictures: await Promise.all(
      asked.pictures.map(async (picture) => ({ ...picture, sha256: await sha256Of(picture.file) })),
    ),
    at: new Date().toISOString(),
  };
  const contentOf = (one: MultiViewAttempt): string =>
    `${JSON.stringify(forFile(one, folder), null, 2)}\n`;
  let number = 0;
  let isAnswered = false;
  const cardFile = (): string => join(folder, `${view}.try-${number}.json`);

  return {
    async reserve(mostTries: number): Promise<boolean> {
      for (;;) {
        const tries = await takenNumbers(folder, view);
        if (tries.length >= mostTries) {
          return false;
        }
        number = Math.max(0, ...tries) + 1;
        try {
          await writeFile(cardFile(), contentOf(card), { flag: "wx" });
          return true;
        } catch (error) {
          if (!isTaken(error)) {
            throw error;
          }
        }
      }
    },
    claimPlace(): Promise<string> {
      isAnswered = true;
      return Promise.resolve(join(folder, `${view}.try-${number}`));
    },
    async made(picture: Picture, weekLeft?: number): Promise<MultiViewAttempt> {
      const sha256 = await sha256Of(picture.file);
      const left = weekLeft === undefined ? {} : { weekLeft };
      const kept = { ...card, made: { try: number, picture, sha256, ...left } };
      writeWhole(cardFile(), forFile(kept, folder));
      return kept;
    },
    refused: (why: string): MultiViewAttempt => ({ ...card, why }),
    async failed(error: Error): Promise<MultiViewAttempt> {
      const failure = { ...card, why: error.message };
      if (isAnswered) {
        writeWhole(cardFile(), forFile(failure, folder));
        return failure;
      }
      if (!(error instanceof OutOfUsage || error instanceof MissingHere)) {
        const when = card.at.replaceAll(/[:.]/g, "-");
        await writeFile(join(folder, `${view}.no-picture-${when}.json`), contentOf(failure), {
          flag: "wx",
        });
      }
      await rm(cardFile());
      return failure;
    },
  };
}

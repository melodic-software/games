import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { writeWhole } from "./atomic-write.ts";
import { jsonFrom } from "./json-from.ts";

interface Saved {
  readonly format: string;
  readonly version: number;
  readonly round: string;
}
interface Kind<Answer extends Saved> {
  readonly folder: string;
  readonly by: string;
  readonly format: Answer["format"];
  readonly version: Answer["version"];
  readonly withPaths: (answer: Answer, move: (path: string) => string) => Answer;
}

/** What one person said about each round, one file for a round. Takes and gives full paths. */
export function openAnswerFiles<Answer extends Saved>({
  folder,
  by,
  format,
  version,
  withPaths,
}: Kind<Answer>) {
  const pathOf = (round: string): string => join(folder, `${round}.${by}.json`);

  return {
    read(round: string): Answer | undefined {
      const path = pathOf(round);
      if (!existsSync(path)) {
        return undefined;
      }
      const kept = jsonFrom(readFileSync(path, "utf8"));
      if (kept?.["format"] !== format) {
        throw new Error(`${path} is no ${format}. Move it away, or choose another folder.`);
      }
      if (kept["version"] !== version) {
        throw new Error(
          `${path} is ${format}/${kept["version"]}, but ${format}/${version} is needed. Move it away, or choose another folder.`,
        );
      }
      return withPaths(kept as unknown as Answer, (file) => resolve(folder, file));
    },
    write(answer: Answer): void {
      writeWhole(
        pathOf(answer.round),
        withPaths(answer, (file) => relative(folder, file)),
      );
    },
    remove(round: string): void {
      rmSync(pathOf(round), { force: true });
    },
  };
}

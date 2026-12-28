import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { withTodaysNames } from "@melodic-software/command-runner/format-names.ts";

import { writeWhole } from "./atomic-write.ts";
import { jsonFrom } from "./json-from.ts";

interface Kind<Answer> {
  readonly folder: string;
  readonly by: string;
  readonly format: string;
  readonly understand: (kept: Record<string, unknown>) => Answer | undefined;
  readonly withPaths: (answer: Answer, move: (path: string) => string) => Answer;
}

/** What one person said about each round, one file for a round. Takes and gives full paths. */
export function openAnswerFiles<Answer extends { readonly round: string }>({
  folder,
  by,
  format,
  understand,
  withPaths,
}: Kind<Answer>) {
  const pathOf = (round: string): string => join(folder, `${round}.${by}.json`);

  return {
    read(round: string): Answer | undefined {
      const path = pathOf(round);
      if (!existsSync(path)) {
        return undefined;
      }
      const kept = withTodaysNames(jsonFrom(readFileSync(path, "utf8")));
      const answer = kept?.["format"] === format ? understand(kept) : undefined;
      if (!answer) {
        throw new Error(`${path} is no ${format}. Move it away, or choose another folder.`);
      }
      return withPaths(answer, (file) => resolve(folder, file));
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

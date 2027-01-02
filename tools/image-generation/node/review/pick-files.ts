import { openAnswerFiles } from "../answer-files.ts";
import { type AnyPick, pickOfToday } from "../candidates/upgrade-formats.ts";
import type { ImagePick } from "../generated/image-pick.ts";

const known: readonly unknown[] = [1, 2] satisfies AnyPick["version"][];

const withPaths = (pick: ImagePick, move: (path: string) => string): ImagePick => ({
  ...pick,
  picked: pick.picked.map((one) => ({ ...one, file: move(one.file) })),
  ...(pick.disliked && {
    disliked: pick.disliked.map(({ file, ...one }) => ({
      ...one,
      ...(file && { file: move(file) }),
    })),
  }),
});

/** One file for each round. Takes and gives full paths. */
export const openPickFiles = (folder: string, by: string) =>
  openAnswerFiles<ImagePick>({
    folder,
    by,
    format: "image-pick",
    understand: (kept) =>
      known.includes(kept["version"]) ? pickOfToday(kept as unknown as AnyPick) : undefined,
    withPaths,
  });

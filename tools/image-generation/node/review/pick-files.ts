import { openAnswerFiles } from "../answer-files.ts";
import type { PicturePick } from "../generated/image-pick.ts";

const known: PicturePick["version"] = 1;

const withPaths = (pick: PicturePick, move: (path: string) => string): PicturePick => ({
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
  openAnswerFiles<PicturePick>({
    folder,
    by,
    format: "picture-pick",
    understand: (kept) =>
      kept["version"] === known ? (kept as unknown as PicturePick) : undefined,
    withPaths,
  });

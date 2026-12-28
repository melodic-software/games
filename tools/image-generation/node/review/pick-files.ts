import { openAnswerFiles } from "../answer-files.ts";
import type { ImagePick } from "../generated/image-pick.ts";

const known: ImagePick["version"] = 1;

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
      kept["version"] === known ? (kept as unknown as ImagePick) : undefined,
    withPaths,
  });

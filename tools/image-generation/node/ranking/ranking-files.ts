import { openAnswerFiles } from "../answer-files.ts";
import type { ImageRanking } from "../generated/image-ranking.ts";

function withPaths(ranking: ImageRanking, move: (path: string) => string): ImageRanking {
  const moved = <Picture extends { file: string }>(picture: Picture): Picture => ({
    ...picture,
    file: move(picture.file),
  });
  return { ...ranking, ranked: ranking.ranked.map(moved), rejected: ranking.rejected.map(moved) };
}

/** One file for each round. Takes and gives full paths. */
export const openRankingFiles = (folder: string, by: string) =>
  openAnswerFiles<ImageRanking>({ folder, by, format: "image-ranking", version: 3, withPaths });

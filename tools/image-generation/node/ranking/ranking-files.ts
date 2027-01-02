import { openAnswerFiles } from "../answer-files.ts";
import type { ImageRanking } from "../generated/image-ranking.ts";

const known: ImageRanking["version"] = 3;

function withPaths(ranking: ImageRanking, move: (path: string) => string): ImageRanking {
  const moved = <Picture extends { file: string }>(picture: Picture): Picture => ({
    ...picture,
    file: move(picture.file),
  });
  return { ...ranking, ranked: ranking.ranked.map(moved), rejected: ranking.rejected.map(moved) };
}

/** One file for each round. Takes and gives full paths. */
export const openRankingFiles = (folder: string, by: string) =>
  openAnswerFiles<ImageRanking>({
    folder,
    by,
    format: "image-ranking",
    understand: (kept) =>
      kept["version"] === known ? (kept as unknown as ImageRanking) : undefined,
    withPaths,
  });

import { openAnswerFiles } from "../answer-files.ts";
import { rankingOfToday } from "../candidates/upgrade-formats.ts";
import type { ImageRanking } from "../generated/image-ranking.ts";
import type { ImageRankingOne } from "../generated/image-ranking-v1.ts";

const known: readonly unknown[] = [1, 2] satisfies (
  | ImageRanking
  | ImageRankingOne
)["version"][];

function withPaths(ranking: ImageRanking, move: (path: string) => string): ImageRanking {
  const moved = <Picture extends { file: string }>(picture: Picture): Picture => ({
    ...picture,
    file: move(picture.file),
  });
  return {
    ...ranking,
    ranked: ranking.ranked.map(moved),
    refused: ranking.refused.map(moved),
  };
}

/** One file for each round. Takes and gives full paths. */
export const openRankingFiles = (folder: string, by: string) =>
  openAnswerFiles<ImageRanking>({
    folder,
    by,
    format: "image-ranking",
    understand: (kept) =>
      known.includes(kept["version"])
        ? rankingOfToday(kept as unknown as ImageRanking | ImageRankingOne)
        : undefined,
    withPaths,
  });

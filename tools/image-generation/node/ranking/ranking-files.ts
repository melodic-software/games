import { openAnswerFiles } from "../answer-files.ts";
import { rankingOfToday } from "../candidates/upgrade-formats.ts";
import type { PictureRanking } from "../generated/image-ranking.ts";
import type { PictureRankingOne } from "../generated/image-ranking-v1.ts";

const known: readonly unknown[] = [1, 2] satisfies (
  | PictureRanking
  | PictureRankingOne
)["version"][];

function withPaths(ranking: PictureRanking, move: (path: string) => string): PictureRanking {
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
  openAnswerFiles<PictureRanking>({
    folder,
    by,
    format: "picture-ranking",
    understand: (kept) =>
      known.includes(kept["version"])
        ? rankingOfToday(kept as unknown as PictureRanking | PictureRankingOne)
        : undefined,
    withPaths,
  });

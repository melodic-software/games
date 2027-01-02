import { openAnswerFiles } from "../answer-files.ts";
import { type AnyRanking, rankingOfToday } from "../candidates/upgrade-formats.ts";
import type { ImageRanking } from "../generated/image-ranking.ts";

const known: readonly unknown[] = [1, 2, 3] satisfies AnyRanking["version"][];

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
      known.includes(kept["version"]) ? rankingOfToday(kept as unknown as AnyRanking) : undefined,
    withPaths,
  });

import type { ImageRanking } from "../../node/generated/image-ranking.ts";
import type { ImageRankingTally } from "../../node/generated/image-ranking-tally.ts";
import { tallyOf } from "../../node/ranking/tally.ts";

interface Given {
  readonly rankings: readonly ImageRanking[];
  readonly by: string;
}

export const run = ({ rankings, by }: Given): ImageRankingTally => tallyOf(rankings, by);

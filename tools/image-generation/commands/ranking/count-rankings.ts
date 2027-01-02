import { type AnyRanking, rankingOfToday } from "../../node/candidates/upgrade-formats.ts";
import type { ImageRankingTally } from "../../node/generated/image-ranking-tally.ts";
import { tallyOf } from "../../node/ranking/tally.ts";

interface Given {
  readonly rankings: readonly AnyRanking[];
  readonly by: string;
}

export const run = ({ rankings, by }: Given): ImageRankingTally =>
  tallyOf(rankings.map(rankingOfToday), by);

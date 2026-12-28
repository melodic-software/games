import { rankingOfToday } from "../../node/candidates/upgrade-formats.ts";
import type { ImageRanking } from "../../node/generated/image-ranking.ts";
import type { ImageRankingTally } from "../../node/generated/image-ranking-tally.ts";
import type { ImageRankingOne } from "../../node/generated/image-ranking-v1.ts";
import { tallyOf } from "../../node/ranking/tally.ts";

interface Given {
  readonly rankings: readonly (ImageRanking | ImageRankingOne)[];
  readonly by: string;
}

export const run = ({ rankings, by }: Given): ImageRankingTally =>
  tallyOf(rankings.map(rankingOfToday), by);

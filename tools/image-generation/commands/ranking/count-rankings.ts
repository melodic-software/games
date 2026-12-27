import { rankingOfToday } from "../../node/candidates/upgrade-formats.ts";
import type { PictureRanking } from "../../node/generated/image-ranking.ts";
import type { PictureTally } from "../../node/generated/image-ranking-tally.ts";
import type { PictureRankingOne } from "../../node/generated/image-ranking-v1.ts";
import { tallyOf } from "../../node/ranking/tally.ts";

interface Given {
  readonly rankings: readonly (PictureRanking | PictureRankingOne)[];
  readonly by: string;
}

export const run = ({ rankings, by }: Given): PictureTally =>
  tallyOf(rankings.map(rankingOfToday), by);

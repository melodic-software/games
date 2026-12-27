import type { PictureRanking } from "./generated/picture-ranking.ts";
import type { PictureRankingOne } from "./generated/picture-ranking-1.ts";
import type { PictureTally } from "./generated/picture-tally.ts";
import { rankingOfToday } from "./older-files.ts";
import { tallyOf } from "./tally.ts";

interface Given {
  readonly rankings: readonly (PictureRanking | PictureRankingOne)[];
  readonly by: string;
}

export const run = ({ rankings, by }: Given): PictureTally =>
  tallyOf(rankings.map(rankingOfToday), by);

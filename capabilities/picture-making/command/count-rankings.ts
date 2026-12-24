import type { PictureRanking } from "./generated/picture-ranking.ts";
import type { PictureTally } from "./generated/picture-tally.ts";
import { tallyOf } from "./tally.ts";

interface Given {
  readonly rankings: readonly PictureRanking[];
  readonly by: string;
}

export const run = ({ rankings, by }: Given): PictureTally => tallyOf(rankings, by);

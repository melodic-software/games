import type { PictureRecord } from "./generated/picture-record.ts";
import { type PicksToCount, tallyPicks } from "./tally-picks.ts";

export const run = (given: PicksToCount): PictureRecord => tallyPicks(given);

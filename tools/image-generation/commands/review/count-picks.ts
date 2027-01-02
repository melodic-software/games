import type { ImagePickTally } from "../../node/generated/image-pick-tally.ts";
import { type PicksToCount, tallyPicks } from "../../node/review/count-picks.ts";

export const run = (given: PicksToCount): ImagePickTally => tallyPicks(given);

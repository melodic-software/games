import { type AnyPick, pickOfToday } from "../../node/candidates/upgrade-formats.ts";
import type { ImagePickTally } from "../../node/generated/image-pick-tally.ts";
import { tallyPicks } from "../../node/review/count-picks.ts";

interface Given {
  readonly picks: readonly AnyPick[];
  readonly by: string;
}

export const run = ({ picks, by }: Given): ImagePickTally =>
  tallyPicks({ picks: picks.map(pickOfToday), by });

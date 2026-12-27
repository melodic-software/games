import type { PictureBrief } from "../../node/generated/image-brief.ts";
import type { PictureRound } from "../../node/generated/image-round.ts";
import { askRound, type RoundSettings } from "../../node/generation/generate-round.ts";
import type { Doors } from "../../node/generation/provider.ts";

interface Given extends RoundSettings {
  readonly brief: PictureBrief;
  readonly folder: string;
  readonly references?: readonly string[];
}

export const run = (given: Given, doors: Doors): Promise<PictureRound> => askRound(given, doors);

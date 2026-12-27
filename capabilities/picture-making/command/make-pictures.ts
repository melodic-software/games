import { askRound, type RoundSettings } from "./ask-round.ts";
import type { PictureBrief } from "./generated/picture-brief.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import type { Doors } from "./maker.ts";

interface Given extends RoundSettings {
  readonly brief: PictureBrief;
  readonly folder: string;
  readonly references?: readonly string[];
}

export const run = (given: Given, doors: Doors): Promise<PictureRound> => askRound(given, doors);

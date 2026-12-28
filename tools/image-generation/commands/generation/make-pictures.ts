import type { ImageBrief } from "../../node/generated/image-brief.ts";
import type { ImageRound } from "../../node/generated/image-round.ts";
import { askRound, type RoundSettings } from "../../node/generation/generate-round.ts";
import type { Doors } from "../../node/generation/provider.ts";

interface Given extends RoundSettings {
  readonly brief: ImageBrief;
  readonly folder: string;
  readonly references?: readonly string[];
}

export const run = (given: Given, doors: Doors): Promise<ImageRound> => askRound(given, doors);

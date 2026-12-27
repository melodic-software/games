import { roundOfToday } from "../../node/candidates/upgrade-formats.ts";
import type { PicturePick } from "../../node/generated/image-pick.ts";
import type { PictureRound } from "../../node/generated/image-round.ts";
import type { PictureRoundOne } from "../../node/generated/image-round-v1.ts";
import { askRound, type RoundSettings } from "../../node/generation/generate-round.ts";
import type { Doors } from "../../node/generation/provider.ts";

interface Given extends RoundSettings {
  readonly round: PictureRound | PictureRoundOne;
  readonly pick: PicturePick;
  readonly folder: string;
}

const fewest = 2;

function wordsFor({ brief }: PictureRound, { picked, remark }: PicturePick): string {
  const wishes = picked.map(
    ({ keep }, index) => `Keep from picture ${index + 1}: ${keep || "what works best"}`,
  );
  return [
    `Make one new picture that joins the best of these ${picked.length} pictures. All of them show the same subject.`,
    ...wishes,
    ...(remark ? [`About all of them: ${remark}`] : []),
    "It must look like one picture by one hand, not like a collage. This is what was asked for at first:",
    brief.words,
  ].join("\n\n");
}

export async function run(
  { round: kept, pick, folder, ...settings }: Given,
  doors: Doors,
): Promise<PictureRound> {
  const round = roundOfToday(kept);
  const { picked } = pick;
  if (pick.round !== round.name) {
    throw new Error(`The pick is about ${pick.round}, but the round is ${round.name}.`);
  }
  if (picked.length < fewest) {
    throw new Error(
      `Joining needs ${fewest} picked pictures or more, and ${round.name} has ${picked.length}.`,
    );
  }
  const strange = picked.find(({ file }) => round.pictures.every((one) => one.file !== file));
  if (strange) {
    throw new Error(`${round.name} has no picture ${strange.file}.`);
  }
  const combines = { round: round.name, words: wordsFor(round, pick) };
  const references = picked.map(({ file }) => file);
  return askRound({ ...settings, brief: round.brief, folder, references, combines }, doors);
}

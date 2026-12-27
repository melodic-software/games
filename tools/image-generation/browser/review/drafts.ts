import type { Drafts } from "@melodic-software/design-system";

import type { Judged, Judgment, RoundToJudge } from "./messages.ts";

interface Unfinished extends Judgment {
  readonly name: string;
}

const keyOf = ({ name, pictures }: Unfinished): string =>
  [name, ...pictures.map(({ mark }) => mark).toSorted()].join(" ");

const wordsOf = ({ remark, pictures }: Unfinished): string =>
  JSON.stringify({
    remark,
    pictures: pictures.map(({ mark, verdict, note }): Judged => ({ mark, verdict, note })),
  });

export function keepDraft(drafts: Pick<Drafts, "putDraft">, round: Unfinished): void {
  drafts.putDraft(keyOf(round), wordsOf(round));
}

/** What was said since then stays. */
export function dropDraft(drafts: Pick<Drafts, "dropDraft">, saved: Unfinished): void {
  drafts.dropDraft(keyOf(saved), wordsOf(saved));
}

/** Whether something was said about the round that was never saved. */
export const hasDraft = (drafts: Pick<Drafts, "draftOf">, round: Unfinished): boolean =>
  drafts.draftOf(keyOf(round)) !== "";

/** The round with what was said about it and never saved. */
export function withDraft(drafts: Pick<Drafts, "draftOf">, round: RoundToJudge): RoundToJudge {
  const kept = drafts.draftOf(keyOf(round));
  if (!kept) {
    return round;
  }
  const draft: Judgment = JSON.parse(kept);
  const pictures = round.pictures.map((picture) => ({
    ...picture,
    ...draft.pictures.find(({ mark }) => mark === picture.mark),
  }));
  return { ...round, remark: draft.remark, pictures };
}

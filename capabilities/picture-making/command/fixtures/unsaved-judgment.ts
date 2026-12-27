import type { Lens } from "@melodic-software/picture-table";
import { keepDrafts } from "@melodic-software/screen-parts";

import type { Opening } from "../pick-page/messages.ts";

const opening = await fetch("/rounds");
const { rounds }: Opening = await opening.json();
const drafts = keepDrafts("choose-pictures ");
for (const { name, pictures } of rounds) {
  const marks = pictures.map(({ mark }) => mark);
  const judged = marks.map((mark, index) => ({ mark, verdict: index ? "no" : "best", note: "" }));
  const key = [name, ...marks.toSorted()].join(" ");
  drafts.putDraft(key, JSON.stringify({ remark: "", pictures: judged }));
}

export const lensesFor = (_kind: string, usual: readonly Lens[]): readonly Lens[] => usual;

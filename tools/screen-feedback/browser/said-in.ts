import type { Comment, Reply } from "../core/generated/feedback-log.ts";
import { rewordingsOf } from "../core/rewording.ts";
import { textOf } from "../core/text.ts";
import { valueChangesOf } from "../core/value-changes.ts";
import { shortened } from "./name-of-mark.ts";
import { word } from "./strings.ts";

const rewordingsShown = (item: Comment | Reply): string[] =>
  rewordingsOf(item).map(({ from: old, to }) => {
    const from = shortened(old);
    return to === ""
      ? word("rewording.without", { from })
      : word("rewording.change", { from, to: shortened(to) });
  });
export const valueChangesInWords = (item: Comment | Reply): string =>
  valueChangesOf(item)
    .map(({ label, from, to }) => word("values.change", { label, from: `${from}`, to: `${to}` }))
    .join(" · ");
export const saidIn = (item: Comment | Reply): string =>
  [textOf(item), ...rewordingsShown(item), valueChangesInWords(item)].filter(Boolean).join(" · ");

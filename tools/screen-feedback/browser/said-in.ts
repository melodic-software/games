import type { Comment, Reply } from "../core/generated/feedback-log.ts";
import { suggestedEditsOf } from "../core/suggested-edit.ts";
import { textOf } from "../core/text.ts";
import { valueChangesOf } from "../core/value-changes.ts";
import { shortened } from "./name-of-mark.ts";
import { word } from "./strings.ts";

const suggestedEditsShown = (item: Comment | Reply): string[] =>
  suggestedEditsOf(item).map(({ from: old, to }) => {
    const from = shortened(old);
    return to === ""
      ? word("suggestedEdit.without", { from })
      : word("suggestedEdit.change", { from, to: shortened(to) });
  });
export const valueChangesInWords = (item: Comment | Reply): string =>
  valueChangesOf(item)
    .map(({ label, from, to }) => word("values.change", { label, from: `${from}`, to: `${to}` }))
    .join(" · ");
export const saidIn = (item: Comment | Reply): string =>
  [textOf(item), ...suggestedEditsShown(item), valueChangesInWords(item)]
    .filter(Boolean)
    .join(" · ");

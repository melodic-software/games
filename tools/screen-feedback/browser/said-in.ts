import type { Comment, Reply } from "../core/generated/feedback-log.ts";
import { rewordingsOf } from "../core/rewording.ts";
import { wordsOf } from "../core/words.ts";
import { shortened } from "./name-of-mark.ts";
import { word } from "./strings.ts";

const rewordingsShown = (item: Comment | Reply): string[] =>
  rewordingsOf(item).map(({ from: old, to }) => {
    const from = shortened(old);
    return to === ""
      ? word("rewording.without", { from })
      : word("rewording.change", { from, to: shortened(to) });
  });
export const saidIn = (item: Comment | Reply): string =>
  [wordsOf(item), ...rewordingsShown(item)].filter(Boolean).join(" · ");

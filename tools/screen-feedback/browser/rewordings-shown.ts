import type { Comment, Reply } from "../core/generated/feedback-log.ts";
import { rewordingsOf } from "../core/rewording.ts";
import { shortened } from "./name-of-mark.ts";
import { word } from "./strings.ts";

export const rewordingsShown = (item: Comment | Reply): string[] =>
  rewordingsOf(item).map(({ from: old, to }) => {
    const from = shortened(old);
    return to === ""
      ? word("rewording.without", { from })
      : word("rewording.change", { from, to: shortened(to) });
  });

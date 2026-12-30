import { make, type OwnIcon, quietKey } from "@melodic-software/design-system";

import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { KnownComment } from "../../core/query.ts";
import { wordsOf } from "../../core/words.ts";
import type { Desk } from "../slice.ts";
import { word } from "../strings.ts";

const pencil: OwnIcon = {
  name: "pencil",
  lines: "M3 13l.7-3 7-7 2.400 2.400-7 7zM9 4.700 11.400 7.100",
};

/** The keys beside something that the person has sent. While more is written about it, that comes first. */
export function keysOfSent(
  { drafts, session, explain }: Desk,
  { comment, unsent }: KnownComment,
  { item, tell }: { readonly item: Comment | Reply; readonly tell: (words: string) => void },
): HTMLElement | undefined {
  async function withdraw(): Promise<void> {
    try {
      await session.withdraw(item.id);
      if (item.id === comment.id) {
        await drafts.close();
      }
    } catch (error) {
      tell(explain(error));
    }
  }
  if (unsent) {
    return undefined;
  }
  // Why: a screen reader reads the keys without the words beside them.
  const words = wordsOf(item);
  return make(
    "span",
    { class: "keys" },
    quietKey({ words: "", icon: pencil, name: word("said.change", { words }) }, () =>
      drafts.begin({ ...drafts.now(), item }),
    ),
    quietKey(
      { words: "", icon: "undo", name: word("said.withdraw", { words }) },
      () => void withdraw(),
    ),
  );
}

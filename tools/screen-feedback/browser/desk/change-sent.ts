import { make, type OwnIcon, quietKey } from "@melodic-software/design-system";
import type { WritingBox } from "@melodic-software/message-composer";

import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { KnownComment } from "../../core/query.ts";
import { wordsOf } from "../../core/words.ts";
import type { Desk } from "../slice.ts";
import { withdrawn } from "../state-icons.ts";
import { word } from "../strings.ts";

const pencil: OwnIcon = {
  name: "pencil",
  lines: "M3 13l.7-3 7-7 2.400 2.400-7 7zM9 4.700 11.400 7.100",
};

interface Said {
  readonly item: Comment | Reply;
  readonly box: Pick<WritingBox, "tell" | "focus">;
}
export const keyToChange = (drafts: Desk["drafts"], item: Comment | Reply): HTMLElement =>
  quietKey({ words: "", icon: pencil, name: word("said.change", { words: wordsOf(item) }) }, () =>
    drafts.begin({ ...drafts.now(), item }),
  );
/** The keys beside something that the person has sent. While more is written about it, that comes first. */
export function keysOfSent(
  { drafts, session, explain, focusPanel }: Desk,
  { comment, unsent }: KnownComment,
  { item, box }: Said,
): HTMLElement | undefined {
  async function withdraw(): Promise<void> {
    try {
      await session.withdraw(item.id);
      if (item.id === comment.id) {
        focusPanel();
      } else {
        box.focus();
      }
    } catch (error) {
      box.tell(explain(error));
    }
  }
  if (unsent.length > 0) {
    return undefined;
  }
  // Why: a screen reader reads the keys without the words beside them.
  const words = wordsOf(item);
  return make(
    "span",
    { class: "keys" },
    keyToChange(drafts, item),
    quietKey(
      { words: "", icon: withdrawn, name: word("said.withdraw", { words }) },
      () => void withdraw(),
    ),
  );
}

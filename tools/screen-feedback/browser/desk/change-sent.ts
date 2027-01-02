import { make, type OwnIcon } from "@melodic-software/design-system";
import type { WritingBox } from "@melodic-software/message-composer";

import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { KnownComment } from "../../core/query.ts";
import { quietButton } from "../keys.ts";
import { saidIn } from "../said-in.ts";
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
export const keyToEdit = (drafts: Desk["drafts"], item: Comment | Reply): HTMLElement =>
  quietButton({ words: "", icon: pencil, name: word("said.edit", { words: saidIn(item) }) }, () =>
    drafts.begin({ ...drafts.now(), item }),
  );
export function keysOfSent(
  { drafts, session, explain, focusPanel }: Desk<"withdraw">,
  known: KnownComment,
  { item, box }: Said,
): HTMLElement | undefined {
  async function withdraw(): Promise<void> {
    try {
      await session.withdraw(item.id);
      if (item.id === known.comment.id) {
        focusPanel();
      } else {
        box.focus();
      }
    } catch (error) {
      box.tell(explain(error));
    }
  }
  if (known.drafts.length > 0) {
    return undefined;
  }
  const words = saidIn(item);
  return make(
    "span",
    { class: "keys" },
    keyToEdit(drafts, item),
    quietButton(
      { words: "", icon: withdrawn, name: word("said.withdraw", { words }) },
      () => void withdraw(),
    ),
  );
}

import { make, say } from "@melodic-software/design-system";

import { detailsOf, type PageState } from "../../core/details.ts";
import { threadIdOf } from "../../core/log.ts";
import { quietButton } from "../keys.ts";
import type { Desk, Draft, View } from "../slice.ts";
import { word } from "../strings.ts";

export function restoreState({ page }: Pick<Desk, "page">) {
  let state: PageState | undefined;
  const told = make("p", { class: "told", role: "status" });
  const key = quietButton(
    { words: word("state.restore"), icon: "undo", name: word("state.restore") },
    () => void restore(),
  );
  function tell(words: string): void {
    say(told, words);
    told.hidden = words === "";
  }
  async function restore(): Promise<void> {
    if (!state) {
      return;
    }
    try {
      await page.restoreState(state.now);
      tell(word("state.restored"));
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      tell(word("state.refused", { why }));
    }
  }
  return {
    key,
    told,
    show({ comments }: View, item: Draft["item"]): void {
      const comment = comments.get(threadIdOf(item))?.comment;
      const { pageState } = comment ? detailsOf(comment) : {};
      if (pageState?.now !== state?.now) {
        state = pageState;
        tell("");
        key.title = word("state.restoreHelp", { description: state?.description ?? "" });
      }
      key.hidden = !(state && page.offers("state"));
    },
  };
}

import { setWords } from "@melodic-software/design-system";

import { threadIdOf } from "../../core/log.ts";
import { hideOfMark } from "../hide-of-mark.ts";
import { quietButton } from "../keys.ts";
import type { Desk, Draft, View } from "../slice.ts";
import { hidden, seen } from "../state-icons.ts";

export function hideMark({ session }: Desk<"hide">) {
  let next: readonly string[] = [];
  const turn = (): void => session.hide(next);
  const hide = quietButton({ words: "", icon: hidden, help: "" }, turn);
  const show = quietButton({ words: "", icon: seen, help: "" }, turn);
  return {
    keys: [hide, show],
    show(view: View, item: Draft["item"]): void {
      const now = hideOfMark(threadIdOf(item), view, item);
      for (const key of [hide, show]) {
        key.hidden = now?.isHidden !== (key === show);
        setWords(key, now?.words ?? "");
        key.title = now?.help ?? "";
      }
      next = now?.hiddenAfter ?? [];
    },
  };
}

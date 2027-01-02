import { threadIdOf } from "../../core/log.ts";
import { quietButton } from "../keys.ts";
import type { Desk, Draft, View } from "../slice.ts";
import { hidden, seen } from "../state-icons.ts";
import { word } from "../strings.ts";

export function hideMark({ session, hasReceiver }: Desk<"hide">) {
  let others: readonly string[] = [];
  let about = "";
  const hide = quietButton(
    { words: word("mark.hide"), icon: hidden, help: word("mark.hideHelp") },
    () => session.hide([...others, about]),
  );
  const show = quietButton(
    { words: word("mark.show"), icon: seen, help: word("mark.hideHelp") },
    () => session.hide(others),
  );
  return {
    keys: [hide, show],
    show({ hiddenComments, places, comments, settings }: View, item: Draft["item"]): void {
      about = threadIdOf(item);
      others = hiddenComments.filter((id) => id !== about);
      const isHidden = others.length < hiddenComments.length;
      const marked = item.motivation === "commenting" ? item : comments.get(about)?.comment;
      const targets = marked?.target ?? [];
      const canHide =
        hasReceiver && settings.now.marks && targets.some(({ id }) => places[id] === "shown");
      hide.hidden = !canHide || isHidden;
      show.hidden = !canHide || !isHidden;
    },
  };
}

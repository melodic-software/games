import { make, say } from "@melodic-software/design-system";

import { type KnownComment, waitingBatches } from "#core/query.ts";

import { cap, quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { bin } from "../../state-icons.ts";
import { word } from "../../strings.ts";

export const history: PanelSlice<"clear"> = ({
  session,
  drafts,
  explain,
  focusPanel,
  openWindow,
}) => {
  let inTheWay: readonly KnownComment[] = [];
  const about = make("p", { class: "told", id: "history-about" });
  const failed = make("p", { class: "told", role: "status" });
  const ask = quietKey(
    { words: word("history.clear"), icon: bin, help: word("history.clearHelp") },
    () => {
      setAsking(true);
      keep.focus();
      question.scrollIntoView({ block: "nearest" });
    },
  );
  const keep = cap(
    { words: word("history.keep"), help: word("history.keepHelp") },
    answered,
    "small",
  );
  const question = make(
    "div",
    {
      class: "sure",
      role: "group",
      "aria-label": word("history.clear"),
      "aria-describedby": about.id,
      hidden: true,
      onkeydown(event: KeyboardEvent) {
        if (event.key === "Escape") {
          event.stopPropagation();
          answered();
        }
      },
    },
    about,
    failed,
    make(
      "div",
      { class: "send" },
      keep,
      cap(
        { words: word("history.delete"), help: word("history.deleteHelp") },
        () => void clear(),
        "small",
      ),
    ),
  );
  const node = make("div", { class: "history" }, ask, question);

  function setAsking(isAsking: boolean): void {
    question.hidden = !isAsking;
    ask.hidden = isAsking;
    say(failed, "");
  }
  function answered(): void {
    setAsking(false);
    ask.focus();
  }
  async function clear(): Promise<void> {
    try {
      if (!(await drafts.close())) {
        say(failed, drafts.trouble());
        return;
      }
      for (const { id } of inTheWay.flatMap(({ unsent }) => unsent)) {
        await drafts.discard(id);
      }
      await session.clear();
      openWindow();
      focusPanel();
    } catch (error) {
      say(failed, explain(error));
    }
  }
  return {
    node,
    place: "body",
    show({ state, comments }) {
      inTheWay = [...comments.values()].filter(({ thread, unsent }) => thread && unsent.length > 0);
      node.hidden = state.threads.size === 0;
      if (node.hidden) {
        setAsking(false);
      }
      const numbers = inTheWay.map(({ number }) => number).join(", ");
      const parts = [
        word("history.sure"),
        ...(waitingBatches(state).length > 0 ? [word("history.unread")] : []),
        ...(numbers ? [word("history.unsent", { numbers })] : []),
      ];
      say(about, parts.join(" "));
    },
  };
};

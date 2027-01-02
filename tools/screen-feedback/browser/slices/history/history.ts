import { make, say } from "@melodic-software/design-system";

import { hasBody, type Item } from "#core/annotation.ts";
import { contentOf } from "#core/edit.ts";
import { isAboutRequest, threadIdOf } from "#core/log.ts";
import { waitingBatches } from "#core/query.ts";

import { decision } from "../../decision.ts";
import { button, quietButton } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { bin } from "../../state-icons.ts";
import { word } from "../../strings.ts";

export const history: PanelSlice<"clear" | "drop"> = ({
  session,
  drafts,
  explain,
  focusPanel,
  openWindow,
}) => {
  let inTheWay: readonly Item[] = [];
  const ask = quietButton(
    { words: word("history.clear"), icon: bin, help: word("history.clearHelp") },
    () => {
      setAsking(true);
      cancel.focus();
      question.scrollIntoView({ block: "nearest" });
    },
  );
  const cancel = button(
    { words: word("history.cancel"), help: word("history.cancelHelp") },
    answered,
    "small",
  );
  const {
    node: question,
    about,
    failed,
  } = decision({
    id: "history-about",
    name: word("history.clear"),
    keys: [
      cancel,
      button(
        { words: word("history.delete"), help: word("history.deleteHelp") },
        () => void clear(),
        "small",
      ),
    ],
  });
  question.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      answered();
    }
  });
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
      for (const item of inTheWay) {
        await (hasBody(item)
          ? drafts.discard(item.id)
          : session.drop({ item, basedOn: contentOf(item) }));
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
    show({ state, comments, drafts: written, draftResponses }) {
      inTheWay = [...written, ...draftResponses].filter((item) =>
        state.threads.has(threadIdOf(item)),
      );
      const threads = [...new Set(inTheWay.map(threadIdOf))];
      node.hidden = state.threads.size === 0;
      if (node.hidden) {
        setAsking(false);
      }
      const numbers = threads.flatMap((id) => comments.get(id)?.number ?? []).join(", ");
      const titles = threads.flatMap((id) => {
        const thread = state.threads.get(id);
        return thread && isAboutRequest(thread) ? thread.request["sf:request"].title : [];
      });
      const parts = [
        word("history.sure"),
        ...(waitingBatches(state).length > 0 ? [word("history.notRead")] : []),
        ...(numbers ? [word("history.drafts", { numbers })] : []),
        ...titles.map((title) => word("history.draftAnswers", { title })),
      ];
      say(about, parts.join(" "));
    },
  };
};

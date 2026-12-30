import { cap, make, type OwnIcon, quietKey, say } from "@melodic-software/design-system";

import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import type { KnownComment } from "#core/query.ts";

import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

const bin: OwnIcon = {
  name: "bin",
  lines: "M3 4.5h10M6.3 4.5V3h3.4v1.5M4.4 4.5 5 13h6l.6-8.5",
};

type Unsent = KnownComment & { readonly unsent: Comment | Reply };
const isInTheWay = (one: KnownComment): one is Unsent =>
  one.thread !== undefined && one.unsent !== undefined;

/** Deletes what was sent and answered, after it has said what goes with it. */
export const history: PanelSlice = ({ session, drafts, explain }) => {
  let unsent: readonly Unsent[] = [];
  const about = make("p", { class: "told" });
  const failed = make("p", { class: "told", role: "status" });
  const ask = quietKey({ words: word("history.clear"), icon: bin }, () => setAsking(true));
  const keep = cap({ words: word("history.keep") }, () => setAsking(false), "small");
  const question = make(
    "div",
    { class: "sure", role: "group", "aria-label": word("history.clear"), hidden: true },
    about,
    failed,
    make(
      "div",
      { class: "send" },
      keep,
      cap({ words: word("history.delete") }, () => void clear(), "small"),
    ),
  );
  const node = make("div", { class: "history" }, ask, question);

  function setAsking(isAsking: boolean): void {
    question.hidden = !isAsking;
    ask.hidden = isAsking;
    say(failed, "");
    // Why: the key that was pressed is gone, and the focus would go to the page with it.
    (isAsking ? keep : ask).focus();
  }
  async function clear(): Promise<void> {
    try {
      await drafts.close();
      for (const one of unsent) {
        await session.drop(one.unsent.id);
      }
      await session.clear();
      setAsking(false);
    } catch (error) {
      say(failed, explain(error));
    }
  }
  return {
    node,
    place: "body",
    show({ state, comments }) {
      const all = [...comments.values()];
      unsent = all.filter(isInTheWay);
      node.hidden = state.threads.size === 0;
      const numbers = unsent.map(({ number }) => number).join(", ");
      const parts = [
        word("history.sure"),
        ...(all.some(({ status }) => status === "sent") ? [word("history.unread")] : []),
        ...(numbers ? [word("history.unsent", { numbers })] : []),
      ];
      say(about, parts.join(" "));
    },
  };
};

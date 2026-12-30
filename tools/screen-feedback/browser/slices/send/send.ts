import { cap, countBadge, make } from "@melodic-software/design-system";

import { isWorthSending } from "#core/compose.ts";

import { wordsForPerson } from "../../refused-words.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

export const send: PanelSlice = ({ session, drafts }) => {
  let ids: readonly string[] = [];
  const count = countBadge();
  const told = make("p", { class: "told", role: "status" });
  const key = cap({ words: word("send.all") }, () => void sendAll(), "small", "go");
  const node = make("div", { class: "send" }, told, count.node, key);

  async function sendAll(): Promise<void> {
    key.disabled = true;
    try {
      await drafts.close();
      await session.send(ids);
      told.textContent = "";
    } catch (error) {
      told.textContent = wordsForPerson(error);
    }
    key.disabled = false;
  }
  return {
    node,
    place: "footer",
    show({ unsent }) {
      ids = unsent.filter(isWorthSending).map(({ id }) => id);
      count.show(ids.length);
      node.hidden = ids.length === 0;
    },
  };
};

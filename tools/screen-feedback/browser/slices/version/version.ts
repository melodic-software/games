import { cap, make, say } from "@melodic-software/design-system";

import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

/** Says that the agent has a newer version of the page, and loads it. What is being written comes back with it. */
export const version: PanelSlice = ({ drafts }) => {
  let isLoading = false;
  const key = cap({ words: word("version.load") }, () => void load(), "small");
  // Why: a screen reader says what is written into it, so it stays empty until there is something to say.
  const notice = make("p", { role: "status" });
  const node = make("div", { class: "version" }, notice, key);

  async function load(): Promise<void> {
    isLoading = true;
    if (await drafts.areKept()) {
      location.reload();
    } else {
      isLoading = false;
    }
  }
  return {
    node,
    place: "body",
    show({ isOutdated, isLost, settings, tool }) {
      node.hidden = !isOutdated || isLost;
      say(notice, node.hidden ? "" : word("version.ready"));
      const isBusy = drafts.now() !== undefined || tool !== undefined;
      if (!node.hidden && settings.now.reload === "auto" && !isBusy && !isLoading) {
        void load();
      }
    },
  };
};

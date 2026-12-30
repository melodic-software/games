import { cap, make } from "@melodic-software/design-system";

import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

/** Says that the agent has a newer version of the page, and loads it. What is being written comes back with it. */
export const version: PanelSlice = ({ drafts }) => {
  let isLoading = false;
  const key = cap({ words: word("version.load") }, () => void load(), "small");
  const node = make("div", { class: "version", role: "status" }, word("version.ready"), key);

  async function load(): Promise<void> {
    if (await drafts.areKept()) {
      location.reload();
    }
  }
  return {
    node,
    place: "body",
    show({ isOutdated, isLost, settings, tool }) {
      node.hidden = !isOutdated || isLost;
      const isBusy = drafts.now() !== undefined || tool !== undefined;
      if (!node.hidden && settings.now.reload === "auto" && !isBusy && !isLoading) {
        isLoading = true;
        void load();
      }
    },
  };
};

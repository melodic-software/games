import { make, say } from "@melodic-software/design-system";

import { button } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

const styles = new URL("./version.css", import.meta.url).href;

const offerVersion: PanelSlice = ({ screen, drafts }) => {
  screen.wear(styles);
  let isLoading = false;
  const key = button(
    { words: word("version.load"), help: word("version.loadHelp") },
    () => void load(),
    "small",
  );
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
    place: "front",
    show({ isOutdated, connection, settings, tool }) {
      node.hidden = !isOutdated || connection !== "connected";
      say(notice, node.hidden ? "" : word("version.ready"));
      const isBusy = drafts.now() !== undefined || tool !== undefined;
      if (!node.hidden && settings.now.reload === "auto" && !isBusy && !isLoading) {
        void load();
      }
    },
  };
};

export const version: PanelSlice = Object.assign(offerVersion, { settings: ["reload"] as const });

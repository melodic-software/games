import { make } from "@melodic-software/design-system";

import type { PanelSlice } from "../../browser/slice.ts";

export const sampleWindow: PanelSlice = ({ openWindow }) => {
  const count = make("p");
  const opened = make("p");
  let timesOpened = 0;
  return {
    node: make(
      "div",
      {},
      count,
      opened,
      make("button", { type: "button", onclick: () => openWindow("settings") }, "Other window"),
    ),
    place: "window",
    name: "sample",
    icon: "spot",
    title: "Sample",
    help: "A window that only a test adds",
    atFirst: "closed",
    opened() {
      timesOpened += 1;
      opened.textContent = `Opened: ${timesOpened}`;
    },
    show({ comments }) {
      count.textContent = `Comments: ${comments.size}`;
    },
  };
};

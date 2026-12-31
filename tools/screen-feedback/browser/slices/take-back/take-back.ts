import { make } from "@melodic-software/design-system";

import { quietKey } from "../../keys.ts";
import { isAboutPage, type PanelSlice } from "../../slice.ts";
import { bin } from "../../state-icons.ts";
import { word } from "../../strings.ts";

export const takeBack: PanelSlice = ({ drafts, focusPanel }) => {
  const undo = quietKey(
    { words: "", icon: "undo", name: word("marks.undo") },
    () => void drafts.undo(),
  );
  const drop = quietKey({ words: "", icon: bin, name: word("write.delete") }, () => {
    drafts.deleteUnsent();
    focusPanel();
  });
  return {
    node: make("div", { class: "take-back" }, drop, undo),
    place: "tools",
    show() {
      const draft = drafts.now();
      const isInEditor = draft !== undefined && !isAboutPage(draft);
      undo.disabled = isInEditor || !drafts.canUndo();
      drop.disabled = isInEditor || !drafts.hasUnsent();
    },
  };
};

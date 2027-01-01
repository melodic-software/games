import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

export const undo: PanelSlice = ({ drafts, openWindow }) => {
  const key = quietKey({ words: word("marks.undo"), icon: "undo", help: word("undo.help") }, () => {
    openWindow();
    void drafts.undo();
  });
  return {
    node: key,
    place: "body",
    show() {
      key.disabled = !drafts.canUndo();
    },
  };
};

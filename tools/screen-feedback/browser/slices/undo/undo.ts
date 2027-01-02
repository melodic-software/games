import { quietButton } from "../../keys.ts";
import type { PanelPart, PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

export const undo: PanelSlice = ({ drafts, openWindow }) => {
  const keyTo = (act: "undo" | "redo", isPossible: () => boolean): PanelPart => {
    const face = { words: word(`marks.${act}`), icon: act, help: word(`${act}.help`) };
    const key = quietButton(face, () => {
      openWindow();
      void drafts[act]();
    });
    return {
      node: key,
      place: "body",
      show() {
        key.disabled = !isPossible();
      },
    };
  };
  return [keyTo("undo", drafts.canUndo), keyTo("redo", drafts.canRedo)];
};

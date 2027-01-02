import { quietButton } from "../../keys.ts";
import type { PanelPart, PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { actionsToUndo } from "./actions-to-undo.ts";

export const undo: PanelSlice = ({ drafts, openWindow }) => {
  const isPossible = { undo: drafts.canUndo, redo: drafts.canRedo };
  const keyTo = (act: "undo" | "redo"): PanelPart => {
    const face = { words: word(`marks.${act}`), icon: act, help: word(`${act}.help`) };
    const key = quietButton(face, () => {
      openWindow();
      void drafts[act]();
    });
    return {
      node: key,
      place: "body",
      show() {
        key.disabled = !isPossible[act]();
      },
    };
  };
  return [keyTo("undo"), keyTo("redo"), ...actionsToUndo({ drafts })];
};

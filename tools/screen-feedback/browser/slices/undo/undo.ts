import { quietButton } from "../../keys.ts";
import type { ContextAction, PanelPart, PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

type Act = "undo" | "redo";

export const undo: PanelSlice = ({ drafts, openWindow }) => {
  const isPossible = { undo: drafts.canUndo, redo: drafts.canRedo };
  const actionTo = (act: Act): ContextAction => ({
    place: "context-menu",
    about: ["page"],
    section: "change",
    rowsOn: () =>
      isPossible[act]()
        ? [
            {
              words: word(`marks.${act}`),
              help: word(`${act}.help`),
              choose: () => void drafts[act](),
            },
          ]
        : [],
  });
  const keyTo = (act: Act): PanelPart => {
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
  return [keyTo("undo"), keyTo("redo"), actionTo("undo"), actionTo("redo")];
};

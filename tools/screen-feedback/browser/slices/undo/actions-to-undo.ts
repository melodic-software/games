import type { ContextAction, Desk } from "../../slice.ts";
import { word } from "../../strings.ts";

export const actionsToUndo = ({ drafts }: Pick<Desk, "drafts">): readonly ContextAction[] =>
  (["undo", "redo"] as const).map((act) => {
    const isPossible = { undo: drafts.canUndo, redo: drafts.canRedo }[act];
    return {
      place: "context-menu",
      about: ["page"],
      section: "change",
      rowsOn: () =>
        isPossible()
          ? [
              {
                words: word(`marks.${act}`),
                help: word(`${act}.help`),
                choose: () => void drafts[act](),
              },
            ]
          : [],
    };
  });

import { passes } from "#core/comment-list.ts";
import { threadIdOf } from "#core/log.ts";

import { calloutsHere } from "../../callouts-here.ts";
import { hideOfMark } from "../../hide-of-mark.ts";
import type { ContextAction, Desk, View } from "../../slice.ts";
import { word } from "../../strings.ts";

type ToDo = Pick<Desk<"hide">, "drafts" | "session" | "keepSetting">;

export function actionsOnMarks({ drafts, session, keepSetting }: ToDo): readonly ContextAction[] {
  function dependsOnSetting(view: View): boolean {
    const { comments, hiddenComments, places, filter, lastRead } = view;
    const { item } = drafts.now() ?? {};
    const opened = item && threadIdOf(item);
    return (
      calloutsHere(view).length > 0 ||
      [...comments.values()].some(
        (one) =>
          one.comment.id !== opened &&
          !hiddenComments.includes(one.comment.id) &&
          passes(filter, one, lastRead) &&
          one.comment.target.some(({ id }) => places[id] === "shown"),
      )
    );
  }
  return [
    {
      place: "context-menu",
      about: ["page"],
      section: "change",
      rowsOn(_, view) {
        const { marks } = view.settings.now;
        return dependsOnSetting(view)
          ? [
              {
                words: word(marks ? "menu.hideMarks" : "marks.show"),
                help: word("marks.showHelp"),
                choose: () => keepSetting("marks", !marks),
              },
            ]
          : [];
      },
    },
    {
      place: "context-menu",
      about: ["mark", "comment"],
      section: "change",
      rowsOn({ id }, view) {
        const now = hideOfMark(id, view, drafts.now()?.item);
        return now
          ? [{ words: now.words, help: now.help, choose: () => session.hide(now.hiddenAfter) }]
          : [];
      },
    },
  ];
}

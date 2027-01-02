import { passes } from "../core/comment-list.ts";
import { threadIdOf } from "../core/log.ts";
import type { Draft, View } from "./slice.ts";
import { word } from "./strings.ts";

interface Hiding {
  readonly isHidden: boolean;
  readonly words: string;
  readonly help: string;
  readonly hiddenAfter: readonly string[];
}

/** What hiding or showing the marks of a comment would do, if it would do something now. */
export function hideOfMark(
  comment: string,
  { hiddenComments, places, comments, settings, filter, lastRead }: View,
  opened: Draft["item"] | undefined,
): Hiding | undefined {
  const isOpen = opened !== undefined && threadIdOf(opened) === comment;
  const known = comments.get(comment);
  const marked = isOpen && opened.motivation === "commenting" ? opened : known?.comment;
  const onPage = marked?.target.filter(({ id }) => places[id] === "shown") ?? [];
  const isDrawn =
    isOpen || (settings.now.marks && known !== undefined && passes(filter, known, lastRead));
  if (onPage.length === 0 || !isDrawn) {
    return undefined;
  }
  const others = hiddenComments.filter((id) => id !== comment);
  const isHidden = others.length < hiddenComments.length;
  const isOne = onPage.length === 1;
  return {
    isHidden,
    words: isHidden
      ? word(isOne ? "mark.show" : "mark.showSeveral")
      : word(isOne ? "mark.hide" : "mark.hideSeveral"),
    help: word(isOne ? "mark.hideHelp" : "mark.hideSeveralHelp"),
    hiddenAfter: isHidden ? others : [...others, comment],
  };
}

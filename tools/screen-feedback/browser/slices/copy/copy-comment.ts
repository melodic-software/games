import type { Anchor } from "@melodic-software/design-system";

import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import type { KnownComment } from "#core/query.ts";

import type { ContextAction, Desk } from "../../slice.ts";
import { word } from "../../strings.ts";
import { commentsAsText } from "./as-text.ts";

type ToDo = Pick<Desk<never>, "drafts" | "tellDone">;

export const copyComment =
  ({ drafts, tellDone }: ToDo) =>
  async (known: KnownComment, anchor: Anchor): Promise<void> => {
    const written = drafts.now()?.item;
    const asWritten = <One extends Comment | Reply>(item: One): One =>
      written?.id === item.id ? (written as One) : drafts.latest(item);
    const now = {
      ...known,
      comment: asWritten(known.comment),
      drafts: known.drafts.map(asWritten),
    };
    try {
      await navigator.clipboard.writeText(commentsAsText([now]));
      tellDone(word("copy.copied"), anchor);
    } catch {
      tellDone(word("copy.oneNotCopied"), anchor);
    }
  };

export function actionToCopy(desk: ToDo): ContextAction {
  const copy = copyComment(desk);
  return {
    place: "context-menu",
    about: ["mark", "comment"],
    section: "change",
    rowsOn({ id }, { comments }, anchor) {
      const known = comments.get(id);
      return known
        ? [
            {
              words: word("copy.text"),
              help: word("copy.oneHelp"),
              choose: () => void copy(known, anchor),
            },
          ]
        : [];
    },
  };
}

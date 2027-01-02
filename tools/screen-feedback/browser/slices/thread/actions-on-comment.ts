import type { ContextActions, Desk } from "../../slice.ts";
import { word } from "../../strings.ts";
import { hasPlaceHere } from "../../surface/describe.ts";

const onComment = { place: "context-menu", about: ["mark", "comment"] } as const;

export const waysToComment = ({ openThread }: Desk<never>): ContextActions => ({
  ...onComment,
  section: "open",
  nameOf(id, { comments }) {
    const { number } = comments.get(id) ?? {};
    return number === undefined ? undefined : word("menu.comment", { number });
  },
  actionsOn(id, { comments }) {
    const { status = "withdrawn" } = comments.get(id) ?? {};
    const choose = (): void => openThread(id);
    return status === "withdrawn"
      ? []
      : [{ words: word("menu.open"), help: word("thread.openHelp"), choose }];
  },
});

export const wayToPlace = ({ session }: Desk<"pass">): ContextActions => ({
  place: "context-menu",
  about: ["comment"],
  section: "open",
  actionsOn(id, { comments }) {
    const known = comments.get(id);
    if (!(known && hasPlaceHere(known))) {
      return [];
    }
    const [target] = known.comment.target;
    const choose = (): void => session.pass({ type: "go-to", target: target.id });
    return [{ words: word("thread.showPlace"), choose }];
  },
});

export const waysToRemoveComment = ({
  drafts,
  session,
  tellTrouble,
  tellDone,
  explain,
}: Desk<"withdraw">): ContextActions => ({
  ...onComment,
  section: "remove",
  actionsOn(id, { comments }, anchor) {
    const known = comments.get(id);
    if (!known || known.status === "withdrawn") {
      return [];
    }
    const draft = known.drafts.at(-1);
    if (draft) {
      const choose = (): void => {
        drafts.deleteDraft(draft.id);
        tellDone(word("menu.deleted"), anchor, {
          words: word("marks.undo"),
          help: word("undo.help"),
          isOffered: () => drafts.lastDeleted() === draft.id,
          act: () => void drafts.undo(),
        });
      };
      return [{ words: word("write.delete"), help: word("write.deleteHelp"), choose }];
    }
    const choose = (): void => {
      session.withdraw(id).catch((error: unknown) => tellTrouble(explain(error)));
    };
    return [{ words: word("menu.withdraw"), help: word("menu.withdrawHelp"), choose }];
  },
});

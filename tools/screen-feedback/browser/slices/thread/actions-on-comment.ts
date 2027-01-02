import type { MenuRow } from "@melodic-software/design-system";

import { saysSomething } from "#core/compose.ts";
import { contentOf } from "#core/edit.ts";
import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { newestSent, threadIdOf } from "#core/log.ts";
import { whyNotSent } from "#core/sendable.ts";

import type { ContextThing } from "../../context-menu-of.ts";
import { placeToShow } from "../../place-to-show.ts";
import type { ContextAction, Desk, View } from "../../slice.ts";
import { word } from "../../strings.ts";

type Calls = "pass" | "withdraw";
type ToDo = Pick<
  Desk<Calls>,
  "drafts" | "session" | "openThread" | "edit" | "tellTrouble" | "tellDone" | "explain"
>;
type OnComment = Omit<ContextAction, "place" | "about">;

const isConnected = ({ connection }: View): boolean => connection === "connected";

export function actionsOnComment(desk: ToDo): readonly ContextAction[] {
  const { drafts, session, openThread, edit, tellTrouble, tellDone, explain } = desk;
  const written = ({ id }: ContextThing): Comment | Reply | undefined => {
    const { item } = drafts.now() ?? {};
    return item && threadIdOf(item) === id ? item : undefined;
  };
  const isOpen = (thing: ContextThing): boolean => written(thing) !== undefined;
  function draftOn(thing: ContextThing, { comments }: View): Comment | Reply | undefined {
    const open = drafts.isDraft() ? written(thing) : undefined;
    return open ?? comments.get(thing.id)?.drafts.at(-1);
  }
  function draftNotBeingSent(thing: ContextThing, view: View): Comment | Reply | undefined {
    const draft = draftOn(thing, view);
    return draft && !drafts.isBeingSent(draft.id) ? draft : undefined;
  }
  function isSent({ id }: ContextThing, { comments }: View): boolean {
    const { thread } = comments.get(id) ?? {};
    return thread !== undefined && thread.comment["sf:status"] !== "withdrawn";
  }
  const marksOf = ({ target }: ContextThing, draft: Comment | Reply | undefined): number =>
    draft?.motivation === "commenting" && draft.target.some(({ id }) => id === target)
      ? draft.target.length
      : 0;
  const isOneOfSeveral = (thing: ContextThing, draft: Comment | Reply | undefined): boolean =>
    marksOf(thing, draft) > 1;

  const ofComment: OnComment = {
    section: "open",
    nameOf({ id }, { comments }) {
      const { number } = comments.get(id) ?? {};
      return number === undefined ? word("editor.new") : word("menu.comment", { number });
    },
    rowsOn(thing, { comments }) {
      const { status = "withdrawn" } = comments.get(thing.id) ?? {};
      if (status === "withdrawn" || isOpen(thing)) {
        return [];
      }
      const words = word(status === "question" ? "editor.reply" : "menu.open");
      return [{ words, help: word("thread.openHelp"), choose: () => openThread(thing.id) }];
    },
  };
  const ofOthers: OnComment = {
    section: "open",
    rowsOn: ({ others = [] }, { comments }) =>
      others.flatMap((id): MenuRow[] => {
        const { number, status = "withdrawn" } = comments.get(id) ?? {};
        return number === undefined || status === "withdrawn" || isOpen({ about: "mark", id })
          ? []
          : [
              {
                words: word("files.open", { number }),
                help: word("thread.openHelp"),
                choose: () => openThread(id),
              },
            ];
      }),
  };
  const toEdit: OnComment = {
    section: "open",
    rowsOn(thing, view) {
      const isEdited = written(thing)?.motivation === "commenting";
      return isSent(thing, view) && !draftOn(thing, view) && !isEdited
        ? [{ words: word("menu.edit"), choose: () => edit(thing.id) }]
        : [];
    },
  };
  const toSend: OnComment = {
    section: "open",
    rowsOn(thing, view) {
      const draft = draftNotBeingSent(thing, view);
      const isReady =
        draft !== undefined &&
        saysSomething(draft) &&
        contentOf(draft) !== contentOf(newestSent(view.state, draft)) &&
        whyNotSent(draft, view.state, view.drafts) === undefined;
      async function send(id: string): Promise<void> {
        tellTrouble((await drafts.send(id)) ?? "");
      }
      return isConnected(view) && isReady
        ? [
            {
              words: word("editor.send"),
              help: word("editor.sendHelp"),
              choose: () => void send(draft.id),
            },
          ]
        : [];
    },
  };
  const toPlace: ContextAction = {
    place: "context-menu",
    about: ["comment"],
    section: "open",
    rowsOn({ id }, view) {
      const known = view.comments.get(id);
      const target = known && placeToShow(known, view.places);
      return target !== undefined && isConnected(view)
        ? [
            {
              words: word("thread.showPlace"),
              choose: () => session.pass({ type: "go-to", target }),
            },
          ]
        : [];
    },
  };

  const tellDeleted = (
    what: "menu.markDeleted" | "menu.commentDeleted" | "menu.draftDeleted",
    anchor: Parameters<OnComment["rowsOn"]>[2],
  ): void => {
    const deletion = drafts.lastDeletion();
    tellDone(word(what), anchor, {
      words: word("marks.undo"),
      help: word("undo.help"),
      isOffered: () => deletion !== undefined && drafts.lastDeletion() === deletion,
      act: () => void drafts.undo(),
    });
  };
  const toDeleteMark: OnComment = {
    section: "remove",
    rowsOn(thing, view, anchor) {
      const draft = draftNotBeingSent(thing, view);
      const { id, target = "" } = thing;
      const isSeen = isConnected(view) || isOpen(thing);
      return isOneOfSeveral(thing, draft) && isSeen
        ? [
            {
              words: word("menu.deleteMark"),
              help: word("write.deleteMarkHelp"),
              choose() {
                drafts.deleteMark(id, target);
                tellDeleted("menu.markDeleted", anchor);
              },
            },
          ]
        : [];
    },
  };
  const toDelete: OnComment = {
    section: "remove",
    rowsOn(thing, view, anchor) {
      const draft = draftNotBeingSent(thing, view);
      const isOnlyHere = !view.comments.has(thing.id);
      if (!(draft && (isConnected(view) || isOnlyHere))) {
        return [];
      }
      const isOnlyMark = marksOf(thing, draft) === 1 && !saysSomething(draft);
      const [words, told] = view.comments.get(thing.id)?.thread
        ? (["menu.deleteDraft", "menu.draftDeleted"] as const)
        : ([
            isOneOfSeveral(thing, draft) ? "menu.deleteComment" : "write.delete",
            isOnlyMark ? "menu.markDeleted" : "menu.commentDeleted",
          ] as const);
      return [
        {
          words: word(words),
          help: word("write.deleteHelp"),
          choose() {
            drafts.deleteDraft(draft.id);
            tellDeleted(told, anchor);
          },
        },
      ];
    },
  };
  const toWithdraw: OnComment = {
    section: "remove",
    rowsOn(thing, view) {
      const choose = (): void => {
        session.withdraw(thing.id).catch((error: unknown) => tellTrouble(explain(error)));
      };
      return isConnected(view) && isSent(thing, view) && !draftOn(thing, view)
        ? [{ words: word("menu.withdraw"), help: word("menu.withdrawHelp"), choose }]
        : [];
    },
  };
  const onBoth = { place: "context-menu", about: ["mark", "comment"] } as const;
  return [
    { ...onBoth, ...ofComment },
    { ...onBoth, ...ofOthers },
    { ...onBoth, ...toEdit },
    { ...onBoth, ...toSend },
    toPlace,
    { ...onBoth, ...toDeleteMark },
    { ...onBoth, ...toDelete },
    { ...onBoth, ...toWithdraw },
  ];
}

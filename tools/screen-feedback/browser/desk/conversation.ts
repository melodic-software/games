import type { CommentKinds } from "../../core/comment-kinds.ts";
import type { Neighbors } from "../../core/comment-list.ts";
import { threadIdOf } from "../../core/log.ts";
import { timeOfLastReply } from "../../core/unread-reply.ts";
import { quietButton } from "../keys.ts";
import type { PaneOffer } from "../panes/panes.ts";
import type { CalloutsOnPage, ConversationKey, Desk, View } from "../slice.ts";
import { word } from "../strings.ts";
import { hasPlaceHere } from "../surface/describe.ts";
import { openEditor } from "./editor.ts";
import { type Home, type KeepPlacement, ownWindow } from "./own-window.ts";

export const conversation: PaneOffer = {
  name: "conversation",
  title: word("panes.conversation"),
  size: 52,
  expandsWithContent: true,
};

interface Around {
  readonly home: Home;
  readonly boxesOfCallouts: CalloutsOnPage["boxes"];
  readonly keepPlacement: KeepPlacement;
  readonly neighborsOf: (opened: string) => Neighbors;
  readonly kindsNow: () => CommentKinds | undefined;
  readonly keys: readonly ConversationKey[];
}

function keysBetween(
  { drafts, openThread, session }: Desk<"pass">,
  neighborsOf: Around["neighborsOf"],
) {
  let around: Neighbors = { next: undefined, previous: undefined };
  let target: string | undefined;
  const keyTo = (where: keyof Neighbors): HTMLButtonElement =>
    quietButton({ words: "", icon: "down", name: word(`editor.${where}`), class: where }, () => {
      const { comment } = around[where] ?? {};
      if (comment) {
        openThread(comment.id);
      }
    });
  const [previous, next] = [keyTo("previous"), keyTo("next")];
  const place = quietButton({ words: "", icon: "spot", name: word("thread.showPlace") }, () => {
    if (target !== undefined) {
      session.pass({ type: "go-to", target });
    }
  });
  return {
    keys: [previous, next, place],
    show({ comments }: View): void {
      const { item } = drafts.now() ?? {};
      const known = item && comments.get(threadIdOf(item));
      const isReply = item?.motivation === "replying";
      around = known ? neighborsOf(known.comment.id) : { next: undefined, previous: undefined };
      target = known && hasPlaceHere(known) ? known.comment.target[0].id : undefined;
      previous.hidden = !isReply;
      next.hidden = !isReply;
      place.hidden = !isReply;
      previous.disabled = !around.previous;
      next.disabled = !around.next;
      place.disabled = target === undefined;
    },
  };
}

function markRead({ drafts, session }: Desk<"markRead">, { comments, lastRead }: View): void {
  const { item } = drafts.now() ?? {};
  const known = item && comments.get(threadIdOf(item));
  const time = known ? timeOfLastReply(known) : "";
  if (
    known &&
    document.visibilityState === "visible" &&
    time > (lastRead[known.comment.id] ?? "")
  ) {
    session.markRead(known.comment.id, time).catch(() => undefined);
  }
}

export function openConversation(
  desk: Desk<"useTool" | "withdraw" | "pass" | "hide" | "markRead">,
  { home, boxesOfCallouts, keepPlacement, neighborsOf, kindsNow, keys }: Around,
) {
  const between = keysBetween(desk, neighborsOf);
  const editor = openEditor(desk, { root: home.root, boxesOfCallouts, kindsNow, keys });
  const { node, handle, place: standAtMark } = editor;
  const pane = home.paneOf(conversation.name);
  pane.node.append(pane.heading);
  const own = ownWindow({
    name: conversation.name,
    node,
    handle,
    home,
    keepPlacement,
    standAtMark,
    focus: editor.focus,
  });
  let shown: View | undefined;
  const seeAgain = (): void => shown && markRead(desk, shown);
  editor.windowKeys.prepend(...between.keys, own.pullOut, ...own.keys);
  return {
    ...editor,
    isInPanel: own.isInPanel,
    enter(): void {
      own.enter();
      document.addEventListener("visibilitychange", seeAgain);
    },
    show(view: View): void {
      shown = view;
      const draft = desk.drafts.now();
      pane.fill(draft && JSON.stringify([draft.item.id, desk.drafts.timesBegun()]));
      own.show(view);
      between.show(view);
      editor.show(view);
      seeAgain();
    },
    stop(): void {
      document.removeEventListener("visibilitychange", seeAgain);
      editor.stop();
      own.stop();
    },
  };
}

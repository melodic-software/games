import type { Neighbors } from "../../core/comment-list.ts";
import { hasMark } from "../../core/compose.ts";
import { threadIdOf } from "../../core/log.ts";
import { quietKey } from "../keys.ts";
import type { CalloutsOnPage, Desk, View } from "../slice.ts";
import { word } from "../strings.ts";
import { openEditor } from "./editor.ts";
import { type Home, type KeepPlacement, ownWindow } from "./own-window.ts";

interface Around {
  readonly home: Home;
  readonly panel: HTMLElement;
  readonly nodeOfCallout: CalloutsOnPage["nodeOf"];
  readonly keepPlacement: KeepPlacement;
  readonly neighborsOf: (opened: string) => Neighbors;
}

function keysBetween(
  { drafts, openThread, session }: Desk<"goTo">,
  neighborsOf: Around["neighborsOf"],
) {
  let around: Neighbors = { next: undefined, previous: undefined };
  let target: string | undefined;
  const keyTo = (where: keyof Neighbors): HTMLButtonElement =>
    quietKey({ words: "", icon: "down", name: word(`editor.${where}`), class: where }, () => {
      const { comment } = around[where] ?? {};
      if (comment) {
        openThread(comment.id);
      }
    });
  const [previous, next] = [keyTo("previous"), keyTo("next")];
  const place = quietKey({ words: "", icon: "spot", name: word("thread.showPlace") }, () => {
    if (target !== undefined) {
      session.goTo(target);
    }
  });
  return {
    keys: [previous, next, place],
    show({ comments }: View): void {
      const { item } = drafts.now() ?? {};
      const known = item && comments.get(threadIdOf(item));
      const isReply = item?.motivation === "replying";
      around = known ? neighborsOf(known.comment.id) : { next: undefined, previous: undefined };
      target = known && hasMark(known.comment) ? known.comment.target[0].id : undefined;
      previous.hidden = !isReply;
      next.hidden = !isReply;
      place.hidden = !isReply;
      previous.disabled = !around.previous;
      next.disabled = !around.next;
      place.disabled = target === undefined;
    },
  };
}

export function openConversation(
  desk: Desk<"useTool" | "withdraw" | "goTo" | "hide">,
  { home, panel, nodeOfCallout, keepPlacement, neighborsOf }: Around,
) {
  const between = keysBetween(desk, neighborsOf);
  const editor = openEditor(desk, { panel, nodeOfCallout });
  const { node, handle, place: standAtMark } = editor;
  const own = ownWindow({ name: "conversation", node, handle, home, keepPlacement, standAtMark });
  editor.windowKeys.append(...between.keys, own.pullOut, ...own.keys);
  return {
    ...editor,
    isInPanel: own.isInPanel,
    enter: own.enter,
    show(view: View): void {
      own.show(view);
      between.show(view);
      editor.show(view);
    },
    stop(): void {
      editor.stop();
      own.stop();
    },
  };
}

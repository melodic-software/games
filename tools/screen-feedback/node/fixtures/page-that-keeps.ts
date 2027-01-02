import type { Adapter, Feedback } from "../../browser/adapter.ts";
import {
  type Comment,
  commentAtPlace,
  kindOf,
  markedPlaceOf,
  openInPage,
  textOf,
} from "../../browser/in-page.ts";

export interface KeptSpot {
  readonly anchor: { readonly x: number; readonly y: number };
  readonly text: string;
  readonly kind?: string;
}
const shelf = "spots of the page";
const name = "Map";
const here = globalThis as unknown as { opened: unknown[]; screenFeedback: Adapter };

const picture = Object.assign(document.createElement("div"), { id: "picture", tabIndex: 0 });
picture.style.cssText = "position: fixed; inset: 0 auto auto 0; width: 600px; height: 500px";
picture.style.background = "seagreen";
document.body.append(picture);

let feedback: Feedback | undefined;
here.opened = [];
here.screenFeedback = {
  objects: {
    hitTest: () => undefined,
    getByName: (_, anchor) => ({ name, box: boxAt(anchor as KeptSpot["anchor"]) }),
  },
  onReady(next) {
    feedback = next;
    picture.title = "Ready";
    Object.assign(globalThis, { closeComment: next.close });
  },
};
const boxAt = ({ x, y }: KeptSpot["anchor"]) => ({ x, y, width: 0, height: 0 });
picture.addEventListener("click", ({ clientX: x, clientY: y }) =>
  feedback?.startComment({ name, anchor: { x, y }, box: boxAt({ x, y }) }),
);

const spotOf = (comment: Comment): KeptSpot => {
  const kind = kindOf(comment);
  return {
    anchor: markedPlaceOf(comment)?.anchor as KeptSpot["anchor"],
    text: textOf(comment),
    ...(kind !== undefined && { kind }),
  };
};
openInPage({
  comments: {
    read: () =>
      JSON.parse(localStorage.getItem(shelf) ?? "[]").map(({ anchor, ...said }: KeptSpot) =>
        commentAtPlace({ name, anchor }, said),
      ),
    keep: (comments) => localStorage.setItem(shelf, JSON.stringify(comments.map(spotOf))),
    opened: (comment) => here.opened.push(markedPlaceOf(comment)?.anchor),
  },
  commentKinds: {
    keep: { label: "Keep this" },
    change: { label: "Change this", help: "It gets repaired." },
  },
});

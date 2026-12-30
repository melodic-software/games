import { pageAt } from "../core/address.ts";
import { originOf } from "../core/compose.ts";
import type { Comment, Target } from "../core/generated/feedback-log.ts";
import { threadIdOf } from "../core/log.ts";
import { readSelectors } from "../core/selectors.ts";
import type { FramesAround } from "../core/wire.ts";
import type { View } from "./slice.ts";
import { isHere } from "./surface/describe.ts";
import type { Mark } from "./surface/draw-marks.ts";

const framesOf = ({ scope }: Target): FramesAround | readonly [] =>
  typeof scope === "object" ? scope : [];
// Why: a link to a place on the page around a frame does not make it another frame.
const nameOf = (frames: FramesAround | readonly []): string =>
  JSON.stringify(frames.map(({ source, selector }) => [pageAt(source), selector]));

const marksOf = (comment: Comment, about: Omit<Mark, "target" | "from">): Mark[] =>
  comment.target.map((target) => ({ target, from: originOf(comment, target), ...about }));

/** The marks of all comments that still matter, and of the one in the editor, as far as they are in this document. */
export function marksIn(
  frames: FramesAround | undefined,
  { comments, writing, settings }: Pick<View, "comments" | "writing" | "settings">,
): Mark[] {
  const { marks: wanted } = settings.now;
  const written = writing?.item.motivation === "commenting" ? writing.item : undefined;
  const thread = writing && threadIdOf(writing.item);
  const known = [...comments.values()]
    .filter(({ hasLeft, comment }) => comment.id !== written?.id && (!hasLeft || wanted === "all"))
    .flatMap(({ comment, status, number }) => {
      const isInEditor = comment.id === thread;
      return marksOf(comment, {
        status,
        number,
        isInEditor,
        isHidden: wanted === "none" && !isInEditor,
      });
    });
  const number = written && comments.get(written.id)?.number;
  const own = { status: "unsent", isInEditor: true, isHidden: false, ...(number && { number }) };
  const all = written ? [...known, ...marksOf(written, own)] : known;
  const here = nameOf(frames ?? []);
  return all.filter(
    ({ target }) =>
      target.selector !== undefined && isHere(target.source) && nameOf(framesOf(target)) === here,
  );
}

/** The frame in this document that shows a target, or shows the frame that does. */
export function frameTo(target: Target, frames: FramesAround | undefined): Element | undefined {
  const around = framesOf(target);
  const depth = frames?.length ?? 0;
  const holder = around.at(-1 - depth);
  const isBelow =
    nameOf(around.slice(around.length - depth) as unknown as FramesAround) === nameOf(frames ?? []);
  const { path } = readSelectors(holder?.selector);
  return (isBelow && path && document.querySelector(path)) || undefined;
}

/** The frame in this document through which the person sees a mark of the comment in the editor. */
export function frameOfEditor(
  frames: FramesAround | undefined,
  { comments, writing }: Pick<View, "comments" | "writing">,
): Element | undefined {
  const item = writing?.item;
  const comment =
    item?.motivation === "commenting" ? item : item && comments.get(threadIdOf(item))?.comment;
  for (const target of comment?.target ?? []) {
    const frame = frameTo(target, frames);
    if (frame) {
      return frame;
    }
  }
  return undefined;
}

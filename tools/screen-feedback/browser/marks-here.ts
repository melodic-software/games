import { pageAt } from "../core/address.ts";
import { originOf } from "../core/compose.ts";
import type { Comment, Spot } from "../core/generated/feedback-log.ts";
import { threadIdOf } from "../core/log.ts";
import { readSelectors } from "../core/selectors.ts";
import type { FramesAround } from "../core/wire.ts";
import type { View } from "./slice.ts";
import { isHere } from "./surface/describe.ts";
import type { Mark } from "./surface/draw-marks.ts";

const framesOf = ({ scope }: Spot): FramesAround | readonly [] =>
  typeof scope === "object" ? scope : [];
// Why: a link to a place on the page around a frame does not make it another frame.
const nameOf = (frames: FramesAround | readonly []): string =>
  JSON.stringify(frames.map(({ source, selector }) => [pageAt(source), selector]));

const marksOf = (comment: Comment, about: Omit<Mark, "spot" | "from">): Mark[] =>
  comment.target.map((spot) => ({ spot, from: originOf(comment, spot), ...about }));

/** The marks of all comments that still matter, and of the one in the editor, as far as they are in this document. */
export function marksIn(
  frames: FramesAround | undefined,
  { comments, writing }: Pick<View, "comments" | "writing">,
): Mark[] {
  const written = writing?.item.motivation === "commenting" ? writing.item : undefined;
  const thread = writing && threadIdOf(writing.item);
  const known = [...comments.values()]
    .filter(({ hasLeft, comment }) => !hasLeft && comment.id !== written?.id)
    .flatMap(({ comment, status, number }) =>
      marksOf(comment, { status, number, isInEditor: comment.id === thread }),
    );
  const number = written && comments.get(written.id)?.number;
  const own = { status: "unsent", isInEditor: true, ...(number && { number }) };
  const all = written ? [...known, ...marksOf(written, own)] : known;
  const here = nameOf(frames ?? []);
  return all.filter(
    ({ spot }) =>
      spot.selector !== undefined && isHere(spot.source) && nameOf(framesOf(spot)) === here,
  );
}

/** The frame in this document that shows a spot, or shows the frame that does. */
export function frameTo(spot: Spot, frames: FramesAround | undefined): Element | undefined {
  const around = framesOf(spot);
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
  for (const spot of comment?.target ?? []) {
    const frame = frameTo(spot, frames);
    if (frame) {
      return frame;
    }
  }
  return undefined;
}

import { pageAt } from "../core/address.ts";
import { originOf } from "../core/compose.ts";
import type { Comment, Spot } from "../core/generated/feedback-log.ts";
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

const marksOf = (comment: Comment, about: Pick<Mark, "status" | "number">): Mark[] =>
  comment.target.map((spot) => ({ spot, from: originOf(comment, spot), ...about }));

/** The marks of all comments that still matter, and of the one in the editor, as far as they are in this document. */
export function marksIn(
  frames: FramesAround | undefined,
  { comments, writing }: Pick<View, "comments" | "writing">,
): Mark[] {
  const written = writing?.item.motivation === "commenting" ? writing.item : undefined;
  const known = [...comments.values()]
    .filter(({ hasLeft, comment }) => !hasLeft && comment.id !== written?.id)
    .flatMap(({ comment, status, number }) => marksOf(comment, { status, number }));
  const number = written && comments.get(written.id)?.number;
  const all = written
    ? [...known, ...marksOf(written, { status: "unsent", ...(number && { number }) })]
    : known;
  const here = nameOf(frames ?? []);
  return all.filter(
    ({ spot }) =>
      spot.selector !== undefined && isHere(spot.source) && nameOf(framesOf(spot)) === here,
  );
}

/** The frame in this document that shows a spot, or shows the frame that does. */
export function frameTo(
  id: string,
  frames: FramesAround | undefined,
  { comments }: Pick<View, "comments">,
): Element | undefined {
  const spots = [...comments.values()].flatMap(({ comment }) => comment.target);
  const spot = spots.find((one) => one.id === id);
  const around = spot ? framesOf(spot) : [];
  const depth = frames?.length ?? 0;
  const holder = around.at(-1 - depth);
  const isBelow =
    nameOf(around.slice(around.length - depth) as unknown as FramesAround) === nameOf(frames ?? []);
  const { path } = readSelectors(holder?.selector);
  return (isBelow && path && document.querySelector(path)) || undefined;
}

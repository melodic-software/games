import { newIdAlsoOnPlainHttp } from "../core/annotation.ts";
import { passes } from "../core/comment-list.ts";
import { originOf } from "../core/compose.ts";
import type { FramesAround } from "../core/frames.ts";
import type { Comment, Target } from "../core/generated/feedback-log.ts";
import { threadIdOf } from "../core/log.ts";
import { ownKindOf } from "../core/own-targets.ts";
import { readSelectors, selectorsIn } from "../core/selectors.ts";
import { hasUnreadReply } from "../core/unread-reply.ts";
import { pageAt } from "../core/url.ts";
import type { Pointed, View } from "./slice.ts";
import { isHere, urlHere } from "./surface/describe.ts";
import { askedMark, type Mark } from "./surface/draw-marks.ts";

const framesOf = ({ scope }: Target): FramesAround | readonly [] =>
  typeof scope === "object" ? scope : [];
const nameOf = (frames: FramesAround | readonly []): string =>
  JSON.stringify(
    frames.map(({ source, selector }) => [pageAt(source), readSelectors(selector).path]),
  );

const marksOf = (
  comment: Comment,
  { number, ...about }: Omit<Mark, "numbered" | "target" | "from"> & { readonly number?: number },
): Mark[] =>
  comment.target.map((target) => ({
    target,
    from: originOf(comment, target),
    ...(number !== undefined && { numbered: { number, comment: comment.id } }),
    ...about,
  }));

export const isIn = (target: Target, frames: FramesAround | undefined): boolean =>
  nameOf(framesOf(target)) === nameOf(frames ?? []);

export function markAsked(
  { label, frame, ...place }: Pointed,
  last: Pick<Mark, "target"> | undefined,
): Mark {
  const selector = selectorsIn(frame === undefined ? place : { selector: frame });
  const isSame = JSON.stringify(selector) === JSON.stringify(last?.target.selector);
  return {
    target: {
      type: "SpecificResource",
      id: (isSame && last?.target.id) || newIdAlsoOnPlainHttp(),
      source: urlHere(),
      selector,
    },
    status: askedMark,
    isFollowed: false,
    hasUnread: false,
    isBeingWritten: false,
    isHidden: false,
    ...(label !== undefined && { label }),
  };
}

export function marksIn(
  frames: FramesAround | undefined,
  {
    comments,
    writing,
    settings,
    hiddenComments,
    filter,
    lastRead,
  }: Pick<View, "comments" | "writing" | "settings" | "hiddenComments" | "filter" | "lastRead">,
): Mark[] {
  const written = writing?.item.motivation === "commenting" ? writing.item : undefined;
  const thread = writing && threadIdOf(writing.item);
  const known = [...comments.values()]
    .filter(({ comment }) => comment.id !== written?.id)
    .flatMap((one) => {
      const { comment, status, number } = one;
      const isFollowed = comment.id === thread;
      const isListed = settings.now.marks && passes(filter, one, lastRead);
      return marksOf(comment, {
        status,
        number,
        isFollowed,
        hasUnread: hasUnreadReply(one, lastRead),
        isBeingWritten: false,
        isHidden: hiddenComments.includes(comment.id) || !(isListed || isFollowed),
      });
    });
  const number = written && comments.get(written.id)?.number;
  const own = {
    status: "draft",
    isFollowed: true,
    hasUnread: false,
    isBeingWritten: true,
    isHidden: written !== undefined && hiddenComments.includes(written.id),
    ...(number && { number }),
  };
  const all = written ? [...known, ...marksOf(written, own)] : known;
  const isInDocument = (target: Target): boolean => isHere(target.source) && isIn(target, frames);
  const isOnToolHere = ({ scope }: Target): boolean =>
    frames === undefined && typeof scope === "string" && isHere(scope);
  return all.filter(
    ({ target }) =>
      target.selector !== undefined &&
      (ownKindOf(target) ? isOnToolHere(target) : isInDocument(target)),
  );
}

export function frameTo(target: Target, frames: FramesAround | undefined): Element | undefined {
  const around = framesOf(target);
  const depth = frames?.length ?? 0;
  const holder = around.at(-1 - depth);
  const isBelow =
    nameOf(around.slice(around.length - depth) as unknown as FramesAround) === nameOf(frames ?? []);
  const { path } = readSelectors(holder?.selector);
  return (isBelow && path && document.querySelector(path)) || undefined;
}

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

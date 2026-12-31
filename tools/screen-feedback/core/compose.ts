import { newComment, newId } from "./annotation.ts";
import type {
  Comment,
  Goal,
  Origin,
  Reply,
  Snapshot,
  Target,
  Words,
} from "./generated/feedback-log.ts";
import { readSelectors } from "./selectors.ts";
import { kindOf } from "./shapes.ts";
import { wordsOf } from "./words.ts";

/** What one gesture leaves behind. The target brings its whole snapshot. */
export interface Mark {
  readonly target: Target & { readonly state?: Snapshot };
  readonly about?: Goal | Origin | Words;
}
export interface Gesture {
  /** Shift was held, or the person asked for one more mark. */
  readonly isJoining: boolean;
}

export const hasMark = ({ target: [first] }: Comment): boolean => first.selector !== undefined;
export const isOrigin = (one: Comment["body"][number]): one is Origin =>
  one.type === "SpecificResource" && one.purpose === "linking";
/** The arrow that points at a target begins there. */
export const originOf = ({ body }: Pick<Comment, "body">, target: Target): Origin | undefined =>
  body.filter(isOrigin).find((one) => one["sf:at"] === target.id);
const hasWords = (item: Comment | Reply): boolean => wordsOf(item).trim() !== "";

function isDrawn(comment: Comment): boolean {
  const shapes = comment.target.map(({ selector }) => readSelectors(selector).shape);
  return comment.body.some(isOrigin) || shapes.some((one) => one && kindOf(one) !== "point");
}
/** Someone took pains with it. A click alone is no loss. */
export const isWorthKeeping = (item: Comment | Reply): boolean =>
  hasWords(item) || (item.motivation === "commenting" && isDrawn(item));

const isSamePlace = (one: Target, other: Target): boolean =>
  JSON.stringify([one.source, one.scope, one.selector]) ===
  JSON.stringify([other.source, other.scope, other.selector]);

/**
 * A comment with a mark and words is complete, so the next mark begins another one. Until then every
 * mark joins and none is dropped, because dictated words can arrive after the next click.
 */
export function withMark(
  editing: Comment | undefined,
  mark: Mark,
  { isJoining }: Gesture,
): Comment {
  const about = mark.about ? [mark.about] : [];
  const isComplete = editing && hasMark(editing) && hasWords(editing);
  if (!editing || (isComplete && !isJoining)) {
    return { ...newComment(mark.target), body: about };
  }
  const body = [...editing.body, ...about];
  if (!hasMark(editing)) {
    return { ...editing, target: [mark.target], body };
  }
  // Why: who clicks the same thing twice means it once.
  return !mark.about && editing.target.some((one) => isSamePlace(one, mark.target))
    ? editing
    : { ...editing, target: [...editing.target, withSnapshotOnce(mark.target, editing)], body };
}

/** Takes the newest mark away, with what was said about it. Without marks a comment is about the whole page. */
export function withoutLastMark(comment: Comment): Comment {
  const last = comment.target.at(-1);
  const [first, ...others] = comment.target.slice(0, -1);
  const { source } = comment.target[0];
  return {
    ...comment,
    target: first ? [first, ...others] : [{ type: "SpecificResource", id: newId(), source }],
    body: comment.body.filter((one) => !("sf:at" in one) || one["sf:at"] !== last?.id),
  };
}

function withSnapshotOnce({ state, ...target }: Mark["target"], comment: Comment): Target {
  const isHeld = comment.target.some(
    (one) => typeof one.state === "object" && one.state.id === state?.id,
  );
  return state ? { ...target, state: isHeld ? state.id : state } : target;
}

/** A choice alone says nothing. */
export const isWorthSending = (item: Comment | Reply): boolean =>
  item["sf:status"] === "withdrawn" ||
  (item.motivation === "commenting" && hasMark(item)) ||
  item.body.some(
    (one) =>
      one.type !== "TextualBody" ||
      one.purpose === "editing" ||
      ((one.purpose === "commenting" || one.purpose === "replying") && one.value.trim() !== ""),
  );

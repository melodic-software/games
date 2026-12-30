import { newComment, newId } from "./annotation.ts";
import { attachmentsOf } from "./files.ts";
import type {
  Comment,
  Goal,
  Moment,
  Origin,
  Reply,
  Spot,
  Words,
} from "./generated/feedback-log.ts";
import { wordsOf } from "./words.ts";

/** What one gesture leaves behind. The spot brings its whole moment. */
export interface Mark {
  readonly spot: Spot & { readonly state?: Moment };
  readonly about?: Goal | Origin | Words;
}
export interface Gesture {
  /** Shift was held, or the person asked for one more mark. */
  readonly isJoining: boolean;
}

export const hasMark = ({ target: [first] }: Comment): boolean => first.selector !== undefined;
export const isOrigin = (one: Comment["body"][number]): one is Origin =>
  one.type === "SpecificResource" && one.purpose === "linking";
/** The arrow that points at a spot begins there. */
export const originOf = ({ body }: Pick<Comment, "body">, spot: Spot): Origin | undefined =>
  body.filter(isOrigin).find((one) => one["sf:at"] === spot.id);
const hasWords = (item: Comment | Reply): boolean => wordsOf(item).trim() !== "";
/** The person has put something into it that would be lost. A mark alone is quickly made again. */
export const saysSomething = (item: Comment | Reply): boolean =>
  hasWords(item) || attachmentsOf(item).length > 0;

const isSamePlace = (one: Spot, other: Spot): boolean =>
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
    return { ...newComment(mark.spot), body: about };
  }
  const body = [...editing.body, ...about];
  if (!hasMark(editing)) {
    return { ...editing, target: [mark.spot], body };
  }
  // Why: who clicks the same thing twice means it once.
  return !mark.about && editing.target.some((one) => isSamePlace(one, mark.spot))
    ? editing
    : { ...editing, target: [...editing.target, withMomentOnce(mark.spot, editing)], body };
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

function withMomentOnce({ state, ...spot }: Mark["spot"], { target }: Comment): Spot {
  const isHeld = target.some((one) => typeof one.state === "object" && one.state.id === state?.id);
  return state ? { ...spot, state: isHeld ? state.id : state } : spot;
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

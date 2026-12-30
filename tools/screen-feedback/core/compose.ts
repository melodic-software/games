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
  readonly isClick: boolean;
  /** Shift was held, or the person asked for one more mark. */
  readonly isJoining: boolean;
}
/** The comment in the editor. */
export interface Editing {
  readonly comment: Comment;
  /** All its marks are one click, which the next click may correct. */
  readonly isOneClick: boolean;
}

export const hasMark = ({ target: [first] }: Comment): boolean => first.selector !== undefined;
export const isOrigin = (one: Comment["body"][number]): one is Origin =>
  one.type === "SpecificResource" && one.purpose === "linking";
/** The arrow that points at a spot begins there. */
export const originOf = ({ body }: Pick<Comment, "body">, spot: Spot): Origin | undefined =>
  body.filter(isOrigin).find((one) => one["sf:at"] === spot.id);
/** The person has put something into it that would be lost. A mark alone is quickly made again. */
export const saysSomething = (item: Comment | Reply): boolean =>
  wordsOf(item).trim() !== "" || attachmentsOf(item).length > 0;

/** A comment with a mark and words, or a file, is complete, so the next mark begins another one. Until then it joins. */
export function withMark(editing: Editing | undefined, mark: Mark, gesture: Gesture): Editing {
  const { isClick, isJoining } = gesture;
  const about = mark.about ? [mark.about] : [];
  const isComplete = editing && hasMark(editing.comment) && saysSomething(editing.comment);
  if (!editing || (isComplete && !isJoining)) {
    return {
      comment: { ...newComment(mark.spot), body: about },
      isOneClick: isClick,
    };
  }
  const { comment, isOneClick } = editing;
  if (!hasMark(comment) || (isOneClick && isClick && !isJoining)) {
    const body = comment.body.filter((one) => !("sf:at" in one));
    const marked: Comment = {
      ...comment,
      target: [mark.spot],
      body: [...body, ...about],
    };
    return { comment: marked, isOneClick: isClick };
  }
  const target: Comment["target"] = [...comment.target, withMomentOnce(mark.spot, comment)];
  return {
    comment: { ...comment, target, body: [...comment.body, ...about] },
    isOneClick: false,
  };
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

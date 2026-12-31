import { newComment } from "./annotation.ts";
import type {
  Comment,
  Goal,
  Origin,
  Reply,
  Snapshot,
  Target,
  Words,
} from "./generated/feedback-log.ts";

export interface Mark {
  readonly target: Target & { readonly state?: Snapshot };
  readonly about?: Goal | Origin | Words;
}
export interface Gesture {
  readonly isClick: boolean;
  readonly isJoining: boolean;
}
export interface Editing {
  readonly comment: Comment;
  readonly isOneClick: boolean;
}

const hasMark = ({ target: [first] }: Comment): boolean => first.selector !== undefined;
const hasWords = ({ body }: Comment): boolean =>
  body.some(
    (one) =>
      one.type === "TextualBody" &&
      one.purpose === "commenting" &&
      one["sf:at"] === undefined &&
      one.value.trim() !== "",
  );

export function withMark(editing: Editing | undefined, mark: Mark, gesture: Gesture): Editing {
  const { isClick, isJoining } = gesture;
  const about = mark.about ? [mark.about] : [];
  const isComplete = editing && hasMark(editing.comment) && hasWords(editing.comment);
  if (!editing || (isComplete && !isJoining)) {
    return { comment: { ...newComment(mark.target), body: about }, isOneClick: isClick };
  }
  const { comment, isOneClick } = editing;
  if (!hasMark(comment) || (isOneClick && isClick && !isJoining)) {
    const body = comment.body.filter((one) => !("sf:at" in one));
    const marked: Comment = { ...comment, target: [mark.target], body: [...body, ...about] };
    return { comment: marked, isOneClick: isClick };
  }
  const target: Comment["target"] = [...comment.target, withSnapshotOnce(mark.target, comment)];
  return { comment: { ...comment, target, body: [...comment.body, ...about] }, isOneClick: false };
}

function withSnapshotOnce({ state, ...target }: Mark["target"], comment: Comment): Target {
  const isHeld = comment.target.some(
    (one) => typeof one.state === "object" && one.state.id === state?.id,
  );
  return state ? { ...target, state: isHeld ? state.id : state } : target;
}

export const isWorthSending = (item: Comment | Reply): boolean =>
  item["sf:status"] === "withdrawn" ||
  (item.motivation === "commenting" && hasMark(item)) ||
  item.body.some(
    (one) =>
      one.type !== "TextualBody" ||
      one.purpose === "editing" ||
      ((one.purpose === "commenting" || one.purpose === "replying") && one.value.trim() !== ""),
  );

import { newComment, newIdAlsoOnPlainHttp } from "./annotation.ts";
import { attachmentsOf } from "./files.ts";
import type {
  Comment,
  Goal,
  Origin,
  Reply,
  Snapshot,
  Target,
  Words,
} from "./generated/feedback-log.ts";
import { rewordingsOf } from "./rewording.ts";
import { wordsOf } from "./words.ts";

export interface Mark {
  readonly target: Target & { readonly state?: Snapshot };
  readonly about?: Goal | Origin | Words;
}
export interface Gesture {
  readonly isJoining: boolean;
}

export const hasMark = ({ target: [first] }: Comment): boolean => first.selector !== undefined;
export const isOrigin = (one: Comment["body"][number]): one is Origin =>
  one.type === "SpecificResource" && one.purpose === "linking";
export const originOf = ({ body }: Pick<Comment, "body">, target: Target): Origin | undefined =>
  body.filter(isOrigin).find((one) => one["sf:at"] === target.id);
const hasWords = (item: Comment | Reply): boolean =>
  wordsOf(item).trim() !== "" || rewordingsOf(item).length > 0;
export const saysSomething = (item: Comment | Reply): boolean =>
  hasWords(item) || attachmentsOf(item).length > 0;
export const isWorthKeeping = (item: Comment | Reply): boolean =>
  saysSomething(item) ||
  (item.motivation === "commenting" && hasMark(item) && item["sf:missing"] !== undefined);

const isSamePlace = (one: Target, other: Target): boolean =>
  JSON.stringify([one.source, one.scope, one.selector]) ===
  JSON.stringify([other.source, other.scope, other.selector]);

export const joinedBy = (
  editing: Comment | undefined,
  { isJoining }: Gesture,
): Comment | undefined =>
  editing && hasMark(editing) && hasWords(editing) && !isJoining ? undefined : editing;

export function withMark(before: Comment | undefined, mark: Mark, gesture: Gesture): Comment {
  const about = mark.about ? [mark.about] : [];
  const editing = joinedBy(before, gesture);
  if (!editing) {
    return { ...newComment(mark.target), body: about };
  }
  const body = [...editing.body, ...about];
  if (!hasMark(editing)) {
    return { ...editing, target: [mark.target], body };
  }
  return !mark.about && editing.target.some((one) => isSamePlace(one, mark.target))
    ? editing
    : { ...editing, target: [...editing.target, withSnapshotOnce(mark.target, editing)], body };
}

export function withoutLastMark(comment: Comment): Comment {
  const last = comment.target.at(-1);
  const [first, ...others] = comment.target.slice(0, -1);
  const { source } = comment.target[0];
  return {
    ...comment,
    target: first
      ? [first, ...others]
      : [{ type: "SpecificResource", id: newIdAlsoOnPlainHttp(), source }],
    body: comment.body.filter((one) => !("sf:at" in one) || one["sf:at"] !== last?.id),
  };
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

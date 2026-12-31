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
import { isRewording, rewordingsOf } from "./rewording.ts";
import { readSelectors } from "./selectors.ts";
import { wordsOf } from "./words.ts";

export interface Mark {
  readonly target: Target & { readonly state?: Snapshot };
  readonly about?: Goal | Origin | Words;
}
interface Joining {
  readonly isJoining: boolean;
}
export type Gesture = Joining | { readonly isChange: true };

export const hasMark = ({ target: [first] }: Comment): boolean => first.selector !== undefined;
export const isOrigin = (one: Comment["body"][number]): one is Origin =>
  one.type === "SpecificResource" && one.purpose === "linking";
export const originOf = ({ body }: Pick<Comment, "body">, target: Target): Origin | undefined =>
  body.filter(isOrigin).find((one) => one["sf:at"] === target.id);
const hasWords = (item: Comment | Reply): boolean =>
  wordsOf(item).trim() !== "" || rewordingsOf(item).length > 0;
export const saysSomething = (item: Comment | Reply): boolean =>
  hasWords(item) || attachmentsOf(item).length > 0;

function isDrawn(comment: Comment): boolean {
  const shapes = comment.target.map(({ selector }) => readSelectors(selector).shape);
  return comment.body.some(isOrigin) || shapes.some((one) => one && one.kind !== "point");
}
export const isWorthKeeping = (item: Comment | Reply): boolean =>
  saysSomething(item) ||
  (item.motivation === "commenting" &&
    (isDrawn(item) || (hasMark(item) && item["sf:missing"] !== undefined)));

const isSamePlace = (one: Target, other: Target): boolean =>
  JSON.stringify([one.source, one.scope, one.selector]) ===
  JSON.stringify([other.source, other.scope, other.selector]);

export const markIn = ({ target }: Comment, wanted: Target): Target | undefined =>
  target.findLast((one) => isSamePlace(one, wanted));

function withCovered(comment: Comment, at: Target, more: Target["sf:covers"]): Comment {
  const all = [...(at["sf:covers"] ?? []), ...(more ?? [])];
  const [first, ...others] = new Map(all.map((one) => [JSON.stringify(one), one])).values();
  const isNews = others.length + 1 > (at["sf:covers"]?.length ?? 0);
  if (first === undefined || !isNews) {
    return comment;
  }
  const covering = { ...at, "sf:covers": [first, ...others] } satisfies Target;
  const [head, ...rest] = comment.target.map((one) => (one === at ? covering : one));
  return head ? { ...comment, target: [head, ...rest] } : comment;
}

export const joinedBy = (
  editing: Comment | undefined,
  { isJoining }: Joining,
): Comment | undefined =>
  editing && hasMark(editing) && hasWords(editing) && !isJoining ? undefined : editing;

export function withMark(before: Comment | undefined, mark: Mark, gesture: Joining): Comment {
  const about = mark.about ? [mark.about] : [];
  const editing = joinedBy(before, gesture);
  if (!editing) {
    return { ...newComment(mark.target), body: about };
  }
  const body = [...editing.body, ...about];
  if (!hasMark(editing)) {
    return { ...editing, target: [mark.target], body };
  }
  const same = mark.about ? undefined : markIn(editing, mark.target);
  return same
    ? withCovered(editing, same, mark.target["sf:covers"])
    : { ...editing, target: withSnapshotsOnce([...editing.target, mark.target], editing), body };
}

export function withMarkChanged(comment: Comment, changed: Mark["target"]): Comment {
  const [first, ...others] = comment.target;
  const next = (one: Target): Target => (one.id === changed.id ? changed : one);
  return { ...comment, target: withSnapshotsOnce([next(first), ...others.map(next)], comment) };
}

export function withMarksOf(comment: Comment, before: Comment | undefined): Comment {
  const isOfMark = (one: Comment["body"][number]): boolean => "sf:at" in one;
  const isStill = (id: string): boolean => comment.target.some((one) => one.id === id);
  const isBefore = (id: string): boolean => before?.target.some((one) => one.id === id) ?? false;
  const { source } = comment.target[0];
  return {
    ...comment,
    target: before?.target ?? [{ type: "SpecificResource", id: newIdAlsoOnPlainHttp(), source }],
    body: [
      ...comment.body.filter((one) => !isOfMark(one)),
      ...(before?.body.filter(
        (one) => isOfMark(one) && !(isRewording(one) && isStill(one["sf:at"])),
      ) ?? []),
      ...comment.body.filter((one) => isRewording(one) && isBefore(one["sf:at"])),
    ],
  };
}

export function withoutLastMark(comment: Comment): Comment {
  const last = comment.target.at(-1);
  const [first, ...others] = comment.target.slice(0, -1);
  return first
    ? {
        ...comment,
        target: [first, ...others],
        body: comment.body.filter((one) => !("sf:at" in one) || one["sf:at"] !== last?.id),
      }
    : withMarksOf(comment, undefined);
}

function withSnapshotsOnce(targets: readonly [Target, ...Target[]], before: Comment) {
  const snapshots = new Map(
    [...before.target, ...targets].flatMap(({ state }) =>
      typeof state === "object" ? [[state.id, state] as const] : [],
    ),
  );
  const [first, ...others] = targets;
  const held = ({ state, ...target }: Target): Target => {
    const id = typeof state === "object" ? state.id : state;
    if (id === undefined) {
      return target;
    }
    const snapshot = snapshots.get(id) ?? id;
    snapshots.delete(id);
    return { ...target, state: snapshot };
  };
  return [held(first), ...others.map(held)] satisfies Comment["target"];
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

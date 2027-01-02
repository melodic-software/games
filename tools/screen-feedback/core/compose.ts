import { type Item, isResponse, newComment, newIdAlsoOnPlainHttp } from "./annotation.ts";
import { attachmentsOf } from "./files.ts";
import type {
  Comment,
  CommentText,
  Origin,
  Reply,
  Snapshot,
  Target,
} from "./generated/feedback-log.ts";
import { isResponseWorthSending } from "./response.ts";
import { readSelectors } from "./selectors.ts";
import { isSuggestedEdit, suggestedEditsOf } from "./suggested-edit.ts";
import { textOf } from "./text.ts";
import { valueChangesOf } from "./value-changes.ts";

export interface Mark {
  readonly target: Target & { readonly state?: Snapshot };
  readonly about?: Origin | CommentText;
}
interface Joining {
  readonly isJoining: boolean;
}
export type Gesture = Joining | { readonly isChange: true };

export const hasMark = ({ target: [first] }: Comment): boolean => first.selector !== undefined;
export const isOrigin = (one: Comment["body"][number]): one is Origin =>
  one.type === "SpecificResource" && one.purpose === "linking";
export const originOf = ({ body }: Pick<Comment, "body">, target: Target): Origin | undefined =>
  body.filter(isOrigin).find((one) => one["sf:target"] === target.id);
const hasWords = (item: Comment | Reply): boolean =>
  textOf(item).trim() !== "" || suggestedEditsOf(item).length > 0;
export const saysSomething = (item: Comment | Reply): boolean =>
  hasWords(item) || attachmentsOf(item).length > 0 || valueChangesOf(item).length > 0;

function isDrawn(comment: Comment): boolean {
  const shapes = comment.target.map(({ selector }) => readSelectors(selector).shape);
  return comment.body.some(isOrigin) || shapes.some((one) => one && one.kind !== "point");
}
export const isWorthKeeping = (item: Comment | Reply): boolean =>
  saysSomething(item) ||
  (item.motivation === "commenting" &&
    (isDrawn(item) || (hasMark(item) && item["sf:missingFiles"] !== undefined)));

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

const isOfMark = (one: Comment["body"][number]): boolean => "sf:target" in one;
const marksById = (comment: Comment | undefined): ReadonlyMap<string, Target> =>
  new Map(comment?.target.filter(({ selector }) => selector).map((one) => [one.id, one]));
const isSameMark = (one: Target, other: Target): boolean =>
  isSamePlace(one, other) &&
  JSON.stringify(one["sf:covers"]) === JSON.stringify(other["sf:covers"]);

export function withoutMarks(comment: Comment): Comment {
  const [{ source }] = comment.target;
  return {
    ...comment,
    target: [{ type: "SpecificResource", id: newIdAlsoOnPlainHttp(), source }],
    body: comment.body.filter((one) => !isOfMark(one)),
  };
}

export interface MarkStep {
  readonly before: Comment | undefined;
  readonly after: Comment | undefined;
}
export function withoutStep(now: Comment, { before, after }: MarkStep): Comment {
  const [marksBefore, marksAfter, marksNow] = [marksById(before), marksById(after), marksById(now)];
  const isAdded = (id: string): boolean => marksAfter.has(id) && !marksBefore.has(id);
  const isRemoved = (id: string): boolean =>
    marksBefore.has(id) && !marksAfter.has(id) && !marksNow.has(id);
  function isChanged(id: string): boolean {
    const [was, left, is] = [marksBefore.get(id), marksAfter.get(id), marksNow.get(id)];
    return Boolean(was && left && is && isSameMark(is, left) && !isSameMark(is, was));
  }
  const fromBefore = [...marksBefore.values()].map((one) =>
    typeof one.state === "object" ? { ...one, state: one.state.id } : one,
  );
  const idsBefore = [...marksBefore.keys()];
  const placeOf = ({ id }: Target): number =>
    marksBefore.has(id) ? idsBefore.indexOf(id) : idsBefore.length;
  const [first, ...others] = [
    ...fromBefore.filter(({ id }) => isRemoved(id)),
    ...[...marksNow.values()]
      .filter(({ id }) => !isAdded(id))
      .map((one) => (isChanged(one.id) ? fromBefore.find(({ id }) => id === one.id) : one) ?? one),
  ].toSorted((one, other) => placeOf(one) - placeOf(other));
  if (!first) {
    const page = [now, before].find((one) => one && !hasMark(one));
    const without = withoutMarks(now);
    return { ...without, target: page?.target ?? without.target };
  }
  const isBack = (one: Comment["body"][number]): boolean =>
    "sf:target" in one &&
    (isRemoved(one["sf:target"]) || (isChanged(one["sf:target"]) && !isSuggestedEdit(one)));
  return {
    ...now,
    target: withSnapshotsOnce([first, ...others], ...(before ? [before] : []), now),
    body: [
      ...now.body.filter(
        (one) => !(isBack(one) || ("sf:target" in one && isAdded(one["sf:target"]))),
      ),
      ...(before?.body.filter(isBack) ?? []),
    ],
  };
}

export function withoutMark(now: Comment, id: string): Comment {
  const [first, ...others] = now.target.filter((one) => one.id !== id);
  const before = first && { ...now, target: [first, ...others] satisfies Comment["target"] };
  return withoutStep(now, { before, after: now });
}

function withSnapshotsOnce(targets: readonly [Target, ...Target[]], ...known: Comment[]) {
  const snapshots = new Map(
    [...known.flatMap(({ target }) => target), ...targets].flatMap(({ state }) =>
      typeof state === "object" ? [[state.id, state] as const] : [],
    ),
  );
  const [first, ...others] = targets;
  const held = (one: Target): Target => {
    const { state, ...target } = one;
    const id = typeof state === "object" ? state.id : state;
    if (id === undefined) {
      return one;
    }
    const snapshot = snapshots.get(id) ?? id;
    snapshots.delete(id);
    return { ...target, state: snapshot };
  };
  return [held(first), ...others.map(held)] satisfies Comment["target"];
}

export const isWorthSending = (item: Item): boolean =>
  item["sf:status"] === "withdrawn" ||
  (isResponse(item) ? isResponseWorthSending(item) : hasPartWorthSending(item));
const hasPartWorthSending = (item: Comment | Reply): boolean =>
  (item.motivation === "commenting" && hasMark(item)) ||
  item.body.some(
    (one) =>
      one.type !== "TextualBody" ||
      one.purpose === "editing" ||
      ((one.purpose === "commenting" || one.purpose === "replying") && one.value.trim() !== ""),
  );

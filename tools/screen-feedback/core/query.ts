import type { Some } from "./annotation.ts";
import type { Stored } from "./contracts.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import {
  isUnread,
  newestOf,
  type State,
  type Status,
  statusOf,
  type Thread,
  threadIdOf,
} from "./log.ts";
import { type Name, namesOf } from "./names.ts";

export interface WaitingBatch {
  readonly id: string;
  /** Only what still waits, each in its newest version. */
  readonly items: Some<Comment | Reply>;
}

/** What nobody has taken yet, in the order in which it was sent. */
export function waitingBatches({ threads, batches }: State): WaitingBatch[] {
  const unread = [...threads.values()].flatMap(({ messages }) => messages.filter(isUnread));
  const byBatch = Map.groupBy(unread, ({ batch }) => batch);
  return [...batches.keys()].flatMap((id) => {
    const [first, ...rest] = byBatch.get(id)?.map(({ item }) => item) ?? [];
    return first ? [{ id, items: [first, ...rest] }] : [];
  });
}

/** Finished before the last batch was sent, so the page no longer shows them. */
export function threadsThatLeft({ threads, batches }: State): Thread[] {
  const sentAt = (id: string): string => batches.get(id)?.created ?? "";
  const lastSent = newestOf([...batches.values()].map(({ created }) => created));
  return [...threads.values()].filter((thread) => {
    const newest = thread.messages.at(-1);
    const finishedAt = newest?.by === "agent" ? newest.item.created : sentAt(newest?.batch ?? "");
    return ["done", "declined", "withdrawn"].includes(statusOf(thread)) && finishedAt < lastSent;
  });
}

/** A comment as person and agent know it now. */
export interface KnownComment extends Name {
  /** In its newest version, sent or not. */
  readonly comment: Comment;
  readonly status: Status | "unsent";
  /** What was said about it. Without it, it was never sent. */
  readonly thread?: Thread;
  /** What the person has not sent yet: the comment itself, or a reply. */
  readonly unsent?: Comment | Reply;
  /** The page shows it no longer. */
  readonly hasLeft: boolean;
}
interface Known extends Pick<Stored, "unsent" | "numberedComments"> {
  readonly state: State;
}
/** All comments by their ids, in the order in which they began. */
export function knownComments(known: Known): ReadonlyMap<string, KnownComment> {
  const { state, unsent, numberedComments } = known;
  const left = new Set(threadsThatLeft(state).map(({ comment }) => comment.id));
  const started = new Map(unsent.map((item) => [threadIdOf(item), item]));
  return new Map(
    [...namesOf(numberedComments)].flatMap(([id, name]): [string, KnownComment][] => {
      const thread = state.threads.get(id);
      const own = started.get(id);
      const comment = own?.motivation === "commenting" ? own : thread?.comment;
      const status = own || !thread ? "unsent" : statusOf(thread);
      const said = { ...(thread && { thread }), ...(own && { unsent: own }) };
      const hasLeft = left.has(id) && !own;
      return comment ? [[id, { ...name, comment, status, ...said, hasLeft }]] : [];
    }),
  );
}

/** Received, but without a final answer: what a new agent has to take over. */
export const isUnfinished = ({ status }: KnownComment): boolean =>
  ["received", "working", "question"].includes(status);

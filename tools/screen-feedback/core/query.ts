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
  readonly items: Some<Comment | Reply>;
}

export function waitingBatches({ threads, batches }: State): WaitingBatch[] {
  const unread = [...threads.values()].flatMap(({ messages }) => messages.filter(isUnread));
  const byBatch = Map.groupBy(unread, ({ batch }) => batch);
  const inOrderSent = [...batches].toSorted(([oneId, one], [otherId, other]) =>
    `${one.created} ${oneId}` < `${other.created} ${otherId}` ? -1 : 1,
  );
  return inOrderSent.flatMap(([id]) => {
    const [first, ...rest] = byBatch.get(id)?.map(({ item }) => item) ?? [];
    return first ? [{ id, items: [first, ...rest] }] : [];
  });
}

export function threadsThatLeft({ threads, batches }: State): Thread[] {
  const sentAt = (id: string): string => batches.get(id)?.created ?? "";
  const lastSent = newestOf([...batches.values()].map(({ created }) => created));
  return [...threads.values()].filter((thread) => {
    const newest = thread.messages.at(-1);
    const finishedAt = newest?.by === "agent" ? newest.item.created : sentAt(newest?.batch ?? "");
    return ["done", "declined", "withdrawn"].includes(statusOf(thread)) && finishedAt < lastSent;
  });
}

export interface KnownComment extends Name {
  readonly comment: Comment;
  readonly status: Status | "unsent";
  readonly thread?: Thread;
  readonly unsent: readonly (Comment | Reply)[];
  readonly hasLeft: boolean;
}
interface Known extends Pick<Stored, "unsent" | "numberedComments"> {
  readonly state: State;
}
export function knownComments(known: Known): ReadonlyMap<string, KnownComment> {
  const { state, unsent, numberedComments } = known;
  const left = new Set(threadsThatLeft(state).map(({ comment }) => comment.id));
  const started = Map.groupBy(unsent, threadIdOf);
  return new Map(
    [...namesOf(numberedComments)].flatMap(([id, name]): [string, KnownComment][] => {
      const thread = state.threads.get(id);
      const own = started.get(id) ?? [];
      const comment = own.find((item) => item.motivation === "commenting") ?? thread?.comment;
      const status = own.length > 0 || !thread ? "unsent" : statusOf(thread);
      const said = { ...(thread && { thread }), unsent: own };
      const hasLeft = left.has(id) && own.length === 0;
      return comment ? [[id, { ...name, comment, status, ...said, hasLeft }]] : [];
    }),
  );
}

export const isUnfinished = ({ status }: KnownComment): boolean =>
  ["read", "in-progress", "question"].includes(status);

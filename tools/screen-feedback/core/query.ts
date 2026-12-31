import type { Some } from "./annotation.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { isUnread, newestOf, type State, statusOf, type Thread } from "./log.ts";

export interface WaitingBatch {
  readonly id: string;
  /** Only what still waits, each in its newest version. */
  readonly items: Some<Comment | Reply>;
}

/** What nobody has taken yet, in the order in which it was sent. */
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

/** Received, but without a final answer: what a new agent has to take over. */
export const unfinishedThreads = ({ threads }: State): Thread[] =>
  [...threads.values()].filter((thread) =>
    ["received", "working", "question"].includes(statusOf(thread)),
  );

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

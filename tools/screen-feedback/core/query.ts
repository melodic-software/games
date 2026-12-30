import type { Some } from "./annotation.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { isUnread, type State, type Status, statusOf, type Thread } from "./log.ts";

export interface WaitingBatch {
  readonly id: string;
  /** Only what still waits, each in its newest version. */
  readonly items: Some<Comment | Reply>;
}

/** What nobody has taken yet, in the order in which it was sent. */
export function waitingBatches({ threads, batches }: State): WaitingBatch[] {
  const unread = [...threads.values()].flatMap(({ messages }) => messages.filter(isUnread));
  const byBatch = Map.groupBy(unread, ({ batch }) => batch);
  return [...batches].flatMap((id) => {
    const [first, ...rest] = byBatch.get(id)?.map(({ item }) => item) ?? [];
    return first ? [{ id, items: [first, ...rest] }] : [];
  });
}

/** Received, but without a final answer: what a new agent has to take over. */
export const unfinishedThreads = ({ threads }: State): Thread[] =>
  [...threads.values()].filter((thread) =>
    ["received", "working", "question"].includes(statusOf(thread)),
  );

interface Wanted {
  readonly status?: Status;
  readonly page?: string;
  readonly words?: string;
}

export const findThreads = ({ threads }: State, { status, page, words }: Wanted): Thread[] =>
  [...threads.values()].filter(
    (thread) =>
      (status === undefined || statusOf(thread) === status) &&
      (page === undefined || isOnPage(thread, page)) &&
      (words === undefined || says(thread, words.toLowerCase())),
  );

const isOnPage = ({ comment }: Thread, page: string): boolean =>
  comment.target.some(({ source, scope }) => (scope ?? source) === page);

const says = ({ messages }: Thread, words: string): boolean =>
  messages.some(({ item }) =>
    item.body.some((one) => "value" in one && one.value.toLowerCase().includes(words)),
  );

import type { Some } from "./annotation.ts";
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

export interface OnShow {
  /** In its newest version, sent or not. */
  readonly comment: Comment;
  readonly status: Status | "unsent";
  readonly thread?: Thread;
}
/** The comments that a page still shows, with those that are not sent yet. */
export function commentsOnShow(
  state: State,
  unsent: readonly (Comment | Reply)[],
): readonly OnShow[] {
  const left = new Set(threadsThatLeft(state).map(({ comment }) => comment.id));
  const started = new Map(unsent.map((item) => [threadIdOf(item), item]));
  const sent = [...state.threads.values()]
    .filter(({ comment }) => !left.has(comment.id) || started.has(comment.id))
    .map((thread): OnShow => {
      const own = started.get(thread.comment.id);
      return {
        comment: own?.motivation === "commenting" ? own : thread.comment,
        status: own ? "unsent" : statusOf(thread),
        thread,
      };
    });
  const fresh = unsent.flatMap((item): OnShow[] =>
    item.motivation === "commenting" && !state.threads.has(item.id)
      ? [{ comment: item, status: "unsent" }]
      : [],
  );
  return [...sent, ...fresh];
}

/** The number by which person and agent call a comment. 0: it has none. */
export const numberIn = (numberedComments: readonly string[], comment: string): number =>
  numberedComments.indexOf(comment) + 1;

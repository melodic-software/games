import type {
  Acknowledged,
  Answer,
  Batch,
  Comment,
  Explained,
  Fact,
  Reply,
} from "./generated/feedback-log.ts";
import { Refused } from "./refused.ts";

interface Said {
  readonly by: "person";
  readonly item: Comment | Reply;
  readonly batch: string;
  readonly receivedAt?: string;
}
interface Answered {
  readonly by: "agent";
  readonly item: Answer;
}
type Message = Said | Answered;
export interface Thread {
  readonly comment: Comment;
  /** The comment itself, its replies and its answers, each in its newest version, the newest last. */
  readonly messages: readonly Message[];
  /** Finished, and something else was sent since. */
  readonly hasLeft: boolean;
}
/** What follows from the facts. */
export interface State {
  readonly threads: ReadonlyMap<string, Thread>;
  /** In the order in which they were sent. */
  readonly batches: ReadonlySet<string>;
  /** By page: the callouts that it shows. */
  readonly explained: ReadonlyMap<string, Explained>;
}
export type Status = "sent" | "received" | Answer["sf:status"] | "withdrawn";

export const emptyState: State = { threads: new Map(), batches: new Set(), explained: new Map() };

/** Adds all facts or refuses all. A fact that is known, or older than what is known, changes nothing. */
export const merge = (state: State, facts: readonly Fact[]): State => facts.reduce(withFact, state);

function withFact(state: State, fact: Fact): State {
  switch (fact.type) {
    case "sent":
      return withBatch(state, fact.batch);
    case "acknowledged":
      return withReceipt(state, fact);
    case "answered":
      return withAnswer(state, fact.answer);
    case "explained":
      return withCallouts(state, fact);
  }
}

const threadIdOf = (item: Comment | Reply | Answer): string =>
  item.motivation === "commenting" ? item.id : item.target[0];
const versionOf = (item: Comment | Reply): string => item.modified ?? item.created;

export const isUnread = (message: Message): message is Said =>
  message.by === "person" && message.receivedAt === undefined;

/** Derived each time, so it cannot contradict the facts. */
export function statusOf({ comment, messages }: Thread): Status {
  if (comment["sf:status"] === "withdrawn") {
    return "withdrawn";
  }
  if (messages.some(isUnread)) {
    return "sent";
  }
  const newest = messages.findLast(
    ({ by, item }) => by === "agent" || item["sf:status"] !== "withdrawn",
  );
  return newest?.by === "agent" ? newest.item["sf:status"] : "received";
}

/** When the newest version that was sent was written. */
export function versionSent(state: State, item: Comment | Reply): string | undefined {
  const messages = state.threads.get(threadIdOf(item))?.messages ?? [];
  const sent = messages.find((one): one is Said => one.by === "person" && one.item.id === item.id);
  return sent && versionOf(sent.item);
}

export const isSent = (state: State, item: Comment | Reply): boolean =>
  (versionSent(state, item) ?? "") >= versionOf(item);

function withBatch(state: State, { id, first }: Batch): State {
  const isReply = (item: Comment | Reply): number => Number(item.motivation === "replying");
  const commentsFirst = first.items.toSorted((one, other) => isReply(one) - isReply(other));
  const next = commentsFirst.reduce((now, item) => withItem(now, item, id), state);
  if (next === state) {
    return state.batches.has(id) ? state : { ...state, batches: new Set(state.batches).add(id) };
  }
  const threads = [...next.threads].map(([key, thread]) => {
    const isOther = thread === state.threads.get(key);
    const hasLeft = thread.hasLeft || (isOther && isFinished(thread));
    return [key, { ...thread, hasLeft }] as const;
  });
  return { ...next, threads: new Map(threads), batches: new Set(state.batches).add(id) };
}

const isFinished = (thread: Thread): boolean =>
  ["done", "declined", "withdrawn"].includes(statusOf(thread));

function withItem(state: State, item: Comment | Reply, batch: string): State {
  if (isSent(state, item)) {
    return state;
  }
  const thread = state.threads.get(threadIdOf(item));
  const comment = item.motivation === "commenting" ? item : thread?.comment;
  if (!comment) {
    throw new Refused("comment-unknown", threadIdOf(item));
  }
  const others = thread?.messages.filter((one) => one.item.id !== item.id) ?? [];
  const messages = [...others, { by: "person", item, batch } as const];
  return withThread(state, { comment, messages, hasLeft: false });
}

const withThread = (state: State, thread: Thread): State => ({
  ...state,
  threads: new Map(state.threads).set(thread.comment.id, thread),
});

function withReceipt(state: State, { batch, at }: Acknowledged): State {
  if (!state.batches.has(batch)) {
    throw new Refused("batch-unknown", batch);
  }
  const isNew = (message: Message): boolean => isUnread(message) && message.batch === batch;
  return [...state.threads.values()]
    .filter(({ messages }) => messages.some(isNew))
    .reduce((now, thread) => {
      const messages = thread.messages.map((one) =>
        isNew(one) ? { ...one, receivedAt: at } : one,
      );
      return withThread(now, { ...thread, messages });
    }, state);
}

function withAnswer(state: State, answer: Answer): State {
  const id = threadIdOf(answer);
  const thread = state.threads.get(id);
  if (!thread) {
    throw new Refused("comment-unknown", id);
  }
  if (thread.messages.some(({ item }) => item.id === answer.id)) {
    return state;
  }
  if (statusOf(thread) === "withdrawn") {
    throw new Refused("comment-withdrawn", id);
  }
  const unread = thread.messages.find(isUnread);
  if (unread) {
    throw new Refused("batch-not-acknowledged", unread.batch);
  }
  const needsWords = answer["sf:status"] === "question" || answer["sf:status"] === "declined";
  if (needsWords && !answer.body.some(({ value }) => value.trim())) {
    throw new Refused("no-words", id);
  }
  const messages = [...thread.messages, { by: "agent", item: answer } as const];
  return withThread(state, { ...thread, messages, hasLeft: false });
}

const withCallouts = (state: State, fact: Explained): State =>
  (state.explained.get(fact.page)?.at ?? "") >= fact.at
    ? state
    : { ...state, explained: new Map(state.explained).set(fact.page, fact) };

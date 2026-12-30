import type {
  Acknowledged,
  Answer,
  Answered,
  Batch,
  Comment,
  Fact,
  Reply,
} from "./generated/feedback-log.ts";
import { Refused } from "./refused.ts";

interface Said {
  readonly by: "person";
  readonly item: Comment | Reply;
  readonly batch: string;
  readonly receivedAt?: string;
  readonly order: string;
}
interface AgentSaid {
  readonly by: "agent";
  readonly item: Answer;
  readonly order: string;
}
type Message = Said | AgentSaid;
export interface Thread {
  readonly comment: Comment;
  /** The comment itself, its replies and its answers, each in its newest version. An answer follows the batch that it is about, also when it was read in later. */
  readonly messages: readonly Message[];
}
interface SentBatch {
  readonly created: string;
  readonly comments: ReadonlySet<string>;
}
/** What follows from the facts. */
export interface State {
  readonly threads: ReadonlyMap<string, Thread>;
  readonly batches: ReadonlyMap<string, SentBatch>;
  /** The newest time in the facts. */
  readonly latest: string;
}
interface Draft {
  readonly threads: Map<string, Thread>;
  readonly batches: Map<string, SentBatch>;
}
export type Status = "sent" | "received" | Answer["sf:status"] | "withdrawn";

export const emptyState: State = {
  threads: new Map(),
  batches: new Map(),
  latest: new Date(0).toISOString(),
};

/** Adds all facts or refuses all. A fact that is known, or older than what is known, changes nothing. */
export const merge = (state: State, facts: readonly Fact[]): State => mergeNew(state, facts).state;

/** Also says which facts were new. */
export function mergeNew(
  state: State,
  facts: readonly Fact[],
): { readonly state: State; readonly added: readonly Fact[] } {
  const draft: Draft = { threads: new Map(state.threads), batches: new Map(state.batches) };
  const added = facts.filter((fact) => add(draft, fact));
  const latest = newestOf([state.latest, ...added.flatMap(timesOf)]);
  return { state: added.length > 0 ? { ...draft, latest } : state, added };
}

function add(draft: Draft, fact: Fact): boolean {
  switch (fact.type) {
    case "sent":
      return addBatch(draft, fact.batch);
    case "acknowledged":
      return addReceipt(draft, fact);
    case "answered":
      return addAnswer(draft, fact);
    case "explained":
      // Why: nothing shows callouts yet.
      return false;
  }
}

export const newestOf = (times: readonly string[]): string =>
  times.toSorted((one, other) => one.localeCompare(other)).at(-1) ?? "";

function timesOf(fact: Fact): string[] {
  switch (fact.type) {
    case "sent":
      return [fact.batch.created, ...fact.batch.first.items.map(versionOf)];
    case "answered":
      return [fact.answer.created];
    default:
      return [fact.at];
  }
}

/** The comment that an item is, or that it replies to. */
export const threadIdOf = (item: Comment | Reply): string =>
  item.motivation === "commenting" ? item.id : item.target[0];
const versionOf = (item: Comment | Reply): string => item.modified ?? item.created;

export const isUnread = (message: Message): message is Said =>
  message.by === "person" && message.receivedAt === undefined;

/** What was said last and was not taken back. */
export const newestIn = (messages: readonly Message[]): Message | undefined =>
  messages.findLast(({ by, item }) => by === "agent" || item["sf:status"] !== "withdrawn");

/** Derived each time, so it cannot contradict the facts. */
export function statusOf({ comment, messages }: Thread): Status {
  if (comment["sf:status"] === "withdrawn") {
    return "withdrawn";
  }
  if (messages.some(isUnread)) {
    return "sent";
  }
  const newest = newestIn(messages);
  return newest?.by === "agent" ? newest.item["sf:status"] : "received";
}

/** What the person sent with this id, in its newest version. */
export function newestSent(
  { threads }: Pick<State, "threads">,
  item: Comment | Reply,
): Comment | Reply | undefined {
  const messages = threads.get(threadIdOf(item))?.messages ?? [];
  return messages.find((one): one is Said => one.by === "person" && one.item.id === item.id)?.item;
}
/** The same, for whoever knows only the id. */
export const sentWithId = ({ threads }: State, id: string): Comment | Reply | undefined =>
  [...threads.values()]
    .flatMap(({ messages }) => messages)
    .find((one): one is Said => one.by === "person" && one.item.id === id)?.item;

/** This version or a newer one was sent. */
export function isSent(state: Pick<State, "threads">, item: Comment | Reply): boolean {
  const sent = newestSent(state, item);
  return sent !== undefined && versionOf(sent) >= versionOf(item);
}

/** The batch that an answer given now is about. Refuses an answer that would hide something unread. */
export function batchToAnswer({ threads }: State, comment: string): string {
  const thread = threads.get(comment);
  const newest = thread?.messages.findLast((one): one is Said => one.by === "person");
  if (!thread || !newest) {
    throw new Refused("comment-unknown", comment);
  }
  if (statusOf(thread) === "withdrawn") {
    throw new Refused("comment-withdrawn", comment);
  }
  const unread = thread.messages.find(isUnread);
  if (unread) {
    throw new Refused("batch-not-acknowledged", unread.batch);
  }
  return newest.batch;
}

function addBatch(draft: Draft, { id, created, first: { items } }: Batch): boolean {
  const known = draft.batches.get(id);
  const comments = new Set([...(known?.comments ?? []), ...items.map(threadIdOf)]);
  const isReply = (item: Comment | Reply): number => Number(item.motivation === "replying");
  const commentsFirst = items.toSorted((one, other) => isReply(one) - isReply(other));
  const unknown = commentsFirst.filter((item) => !isSent(draft, item));
  for (const item of unknown) {
    const order = `${created} ${id} 0 ${item.created} ${item.id}`;
    addMessage(draft, threadIdOf(item), { by: "person", item, batch: id, order });
  }
  draft.batches.set(id, { created, comments });
  return unknown.length > 0 || comments.size !== known?.comments.size;
}

function addMessage({ threads }: Draft, id: string, message: Message): void {
  const { item } = message;
  const thread = threads.get(id);
  const comment = item.motivation === "commenting" ? item : thread?.comment;
  if (!comment) {
    throw new Refused("comment-unknown", id);
  }
  const others = thread?.messages.filter((one) => one.item.id !== item.id) ?? [];
  const messages = [...others, message].toSorted((one, other) =>
    one.order < other.order ? -1 : 1,
  );
  threads.set(id, { comment, messages });
}

function sentBatch({ batches }: Draft, id: string): SentBatch {
  const batch = batches.get(id);
  if (!batch) {
    throw new Refused("batch-unknown", id);
  }
  return batch;
}

function addReceipt(draft: Draft, { batch, at }: Acknowledged): boolean {
  const isNew = (message: Message): boolean => isUnread(message) && message.batch === batch;
  const changed = [...sentBatch(draft, batch).comments].flatMap((id) => {
    const thread = draft.threads.get(id);
    return thread?.messages.some(isNew) ? [thread] : [];
  });
  for (const { comment, messages } of changed) {
    const read = messages.map((one) => (isNew(one) ? { ...one, receivedAt: at } : one));
    draft.threads.set(comment.id, { comment, messages: read });
  }
  return changed.length > 0;
}

function addAnswer(draft: Draft, { batch, answer }: Answered): boolean {
  const [id] = answer.target;
  const order = `${sentBatch(draft, batch).created} ${batch} 1 ${answer.created} ${answer.id}`;
  if (draft.threads.get(id)?.messages.some(({ item }) => item.id === answer.id)) {
    return false;
  }
  const needsWords = answer["sf:status"] === "question" || answer["sf:status"] === "declined";
  if (needsWords && !answer.body.some(({ value }) => value.trim())) {
    throw new Refused("no-words", id);
  }
  addMessage(draft, id, { by: "agent", item: answer, order });
  return true;
}

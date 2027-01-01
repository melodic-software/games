import type {
  Acknowledged,
  AgentReply,
  Batch,
  CalloutsReplaced,
  Comment,
  LogEvent,
  Replied,
  Reply,
} from "./generated/feedback-log.ts";
import { Refused } from "./refused.ts";
import { pageAt } from "./url.ts";

interface Said {
  readonly by: "user";
  readonly item: Comment | Reply;
  readonly batch: string;
  readonly readAt?: string;
  readonly order: string;
}
interface AgentSaid {
  readonly by: "agent";
  readonly item: AgentReply;
  readonly order: string;
}
type Message = Said | AgentSaid;
export interface Thread {
  readonly comment: Comment;
  readonly messages: readonly Message[];
}
interface SentBatch {
  readonly created: string;
  readonly comments: ReadonlySet<string>;
}
export interface State {
  readonly threads: ReadonlyMap<string, Thread>;
  readonly batches: ReadonlyMap<string, SentBatch>;
  readonly calloutsByPage: ReadonlyMap<string, CalloutsReplaced>;
  readonly latest: string;
}
interface Draft {
  readonly threads: Map<string, Thread>;
  readonly batches: Map<string, SentBatch>;
  readonly calloutsByPage: Map<string, CalloutsReplaced>;
}
export type Status = "sent" | "read" | AgentReply["sf:status"] | "withdrawn";

export const emptyState: State = {
  threads: new Map(),
  batches: new Map(),
  calloutsByPage: new Map(),
  latest: new Date(0).toISOString(),
};

export const merge = (state: State, events: readonly LogEvent[]): State =>
  mergeNew(state, events).state;

export function mergeNew(
  state: State,
  events: readonly LogEvent[],
): { readonly state: State; readonly added: readonly LogEvent[] } {
  const draft: Draft = {
    threads: new Map(state.threads),
    batches: new Map(state.batches),
    calloutsByPage: new Map(state.calloutsByPage),
  };
  const added = events.filter((event) => add(draft, event));
  const latest = newestOf([state.latest, ...added.flatMap(timesOf)]);
  return { state: added.length > 0 ? { ...draft, latest } : state, added };
}

function add(draft: Draft, event: LogEvent): boolean {
  switch (event.type) {
    case "sent":
      return addBatch(draft, event.batch);
    case "acknowledged":
      return addReceipt(draft, event);
    case "replied":
      return addReply(draft, event);
    case "callouts-replaced":
      return addCallouts(draft, event);
  }
}

export const newestOf = (times: readonly string[]): string =>
  times.toSorted((one, other) => one.localeCompare(other)).at(-1) ?? "";

function timesOf(event: LogEvent): string[] {
  switch (event.type) {
    case "sent":
      return [event.batch.created, ...event.batch.first.items.map(versionOf)];
    case "replied":
      return [event.reply.created];
    default:
      return [event.at];
  }
}

export const threadIdOf = (item: Comment | Reply): string =>
  item.motivation === "commenting" ? item.id : item.target[0];
const versionOf = (item: Comment | Reply): string => item.modified ?? item.created;

export const isUnread = (message: Message): message is Said =>
  message.by === "user" && message.readAt === undefined;

export const newestIn = (messages: readonly Message[]): Message | undefined =>
  messages.findLast(({ by, item }) => by === "agent" || item["sf:status"] !== "withdrawn");

export function statusOf({ comment, messages }: Thread): Status {
  if (comment["sf:status"] === "withdrawn") {
    return "withdrawn";
  }
  if (messages.some(isUnread)) {
    return "sent";
  }
  const newest = newestIn(messages);
  return newest?.by === "agent" ? newest.item["sf:status"] : "read";
}

export function newestSent(
  { threads }: Pick<State, "threads">,
  item: Comment | Reply,
): Comment | Reply | undefined {
  const messages = threads.get(threadIdOf(item))?.messages ?? [];
  return messages.find((one): one is Said => one.by === "user" && one.item.id === item.id)?.item;
}
export const sentWithId = ({ threads }: State, id: string): Comment | Reply | undefined =>
  [...threads.values()]
    .flatMap(({ messages }) => messages)
    .find((one): one is Said => one.by === "user" && one.item.id === id)?.item;

export function isSent(state: Pick<State, "threads">, item: Comment | Reply): boolean {
  const sent = newestSent(state, item);
  return sent !== undefined && versionOf(sent) >= versionOf(item);
}

export function batchToReplyTo({ threads }: State, comment: string): string {
  const thread = threads.get(comment);
  const newest = thread?.messages.findLast((one): one is Said => one.by === "user");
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
    addMessage(draft, threadIdOf(item), { by: "user", item, batch: id, order });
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
    const read = messages.map((one) => (isNew(one) ? { ...one, readAt: at } : one));
    draft.threads.set(comment.id, { comment, messages: read });
  }
  return changed.length > 0;
}

function addCallouts({ calloutsByPage }: Draft, event: CalloutsReplaced): boolean {
  const page = pageAt(event.page);
  const isNewer = event.at > (calloutsByPage.get(page)?.at ?? "");
  if (isNewer) {
    calloutsByPage.set(page, event);
  }
  return isNewer;
}

function addReply(draft: Draft, { batch, reply }: Replied): boolean {
  const [id] = reply.target;
  const order = `${sentBatch(draft, batch).created} ${batch} 1 ${reply.created} ${reply.id}`;
  if (draft.threads.get(id)?.messages.some(({ item }) => item.id === reply.id)) {
    return false;
  }
  const needsWords = reply["sf:status"] === "question" || reply["sf:status"] === "declined";
  if (needsWords && !reply.body.some(({ value }) => value.trim())) {
    throw new Refused("no-words", id);
  }
  addMessage(draft, id, { by: "agent", item: reply, order });
  return true;
}

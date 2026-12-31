import { pageAt } from "./address.ts";
import { type Item, isResponse } from "./annotation.ts";
import type {
  Acknowledged,
  Answer,
  Answered,
  Batch,
  Comment,
  Explained,
  Fact,
  Reply,
  Request,
  Requested,
  Response,
} from "./generated/feedback-log.ts";
import { Refused } from "./refused.ts";

interface Said<One extends Item = Comment | Reply> {
  readonly by: "person";
  readonly item: One;
  readonly batch: string;
  readonly readAt?: string;
  readonly order: string;
}
interface AgentSaid {
  readonly by: "agent";
  readonly item: Answer;
  readonly order: string;
}
type Message<One extends Item = Comment | Reply> = Said<One> | AgentSaid;
type AnyMessage = Message<Item>;
export interface Thread {
  readonly comment: Comment;
  readonly messages: readonly Message[];
}
export interface RequestThread {
  readonly request: Request;
  readonly messages: readonly Message<Reply | Response>[];
}
export type AnyThread = Thread | RequestThread;
interface SentBatch {
  readonly created: string;
  readonly threads: ReadonlySet<string>;
}
export interface State {
  readonly threads: ReadonlyMap<string, AnyThread>;
  readonly batches: ReadonlyMap<string, SentBatch>;
  readonly explained: ReadonlyMap<string, Explained>;
  readonly latest: string;
}
interface Draft {
  readonly threads: Map<string, AnyThread>;
  readonly batches: Map<string, SentBatch>;
  readonly explained: Map<string, Explained>;
}
export type Status = "sent" | "read" | Answer["sf:status"] | "withdrawn";

export const emptyState: State = {
  threads: new Map(),
  batches: new Map(),
  explained: new Map(),
  latest: new Date(0).toISOString(),
};

export const merge = (state: State, facts: readonly Fact[]): State => mergeNew(state, facts).state;

export function mergeNew(
  state: State,
  facts: readonly Fact[],
): { readonly state: State; readonly added: readonly Fact[] } {
  const draft: Draft = {
    threads: new Map(state.threads),
    batches: new Map(state.batches),
    explained: new Map(state.explained),
  };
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
      return addCallouts(draft, fact);
    case "requested":
      return addRequest(draft, fact);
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
    case "requested":
      return [fact.request.created];
    default:
      return [fact.at];
  }
}

export const isAboutRequest = (thread: AnyThread): thread is RequestThread => "request" in thread;
export const commentThreads = ({ threads }: Pick<State, "threads">): Thread[] =>
  [...threads.values()].filter((thread): thread is Thread => !isAboutRequest(thread));

export const threadIdOf = (item: Item): string =>
  item.motivation === "commenting" ? item.id : item.target[0];
const versionOf = (item: Item): string => item.modified ?? item.created;

const isUnread = (message: AnyMessage): message is Said<Item> =>
  message.by === "person" && message.readAt === undefined;

const needsNoAnswer = (item: Item): boolean =>
  isResponse(item) || item["sf:status"] === "withdrawn";
export const newestIn = (messages: readonly AnyMessage[]): AnyMessage | undefined =>
  messages.findLast(({ by, item }) => by === "agent" || !needsNoAnswer(item));

export function statusOf(thread: AnyThread): Status {
  const { messages } = thread;
  if (!isAboutRequest(thread) && thread.comment["sf:status"] === "withdrawn") {
    return "withdrawn";
  }
  if (messages.some(isUnread)) {
    return "sent";
  }
  const newest = newestIn(messages);
  return newest?.by === "agent" ? newest.item["sf:status"] : "read";
}

function saidIn(thread: AnyThread | undefined): Said<Item>[] {
  const messages: readonly AnyMessage[] = thread?.messages ?? [];
  return messages.filter((one) => one.by === "person");
}
export const unreadIn = (thread: AnyThread): Said<Item>[] => saidIn(thread).filter(isUnread);
export function newestSent(
  { threads }: Pick<State, "threads">,
  item: Comment | Reply,
): Comment | Reply | undefined;
export function newestSent(state: Pick<State, "threads">, item: Item): Item | undefined;
export function newestSent({ threads }: Pick<State, "threads">, item: Item): Item | undefined {
  return saidIn(threads.get(threadIdOf(item))).find(({ item: { id } }) => id === item.id)?.item;
}
export const sentWithId = ({ threads }: State, id: string): Item | undefined =>
  [...threads.values()].flatMap(saidIn).find(({ item }) => item.id === id)?.item;

export function isSent(state: Pick<State, "threads">, item: Item): boolean {
  const sent = newestSent(state, item);
  return sent !== undefined && versionOf(sent) >= versionOf(item);
}

export function batchToAnswer({ threads }: State, comment: string): string {
  const thread = threads.get(comment);
  const newest = saidIn(thread).at(-1);
  if (!thread) {
    throw new Refused("comment-unknown", comment);
  }
  if (!newest) {
    throw new Refused("nothing-said", comment);
  }
  if (statusOf(thread) === "withdrawn") {
    throw new Refused("comment-withdrawn", comment);
  }
  const [unread] = unreadIn(thread);
  if (unread) {
    throw new Refused("batch-not-acknowledged", unread.batch);
  }
  return newest.batch;
}

function addBatch(draft: Draft, { id, created, first: { items } }: Batch): boolean {
  const known = draft.batches.get(id);
  const threads = new Set([...(known?.threads ?? []), ...items.map(threadIdOf)]);
  const isReply = (item: Item): number => Number(item.motivation === "replying");
  const commentsFirst = items.toSorted((one, other) => isReply(one) - isReply(other));
  const unknown = commentsFirst.filter((item) => !isSent(draft, item));
  for (const item of unknown) {
    const order = `${created} ${id} 0 ${item.created} ${item.id}`;
    addMessage(draft, threadIdOf(item), { by: "person", item, batch: id, order });
  }
  draft.batches.set(id, { created, threads });
  return unknown.length > 0 || threads.size !== known?.threads.size;
}

function addRequest({ threads }: Draft, { request }: Requested): boolean {
  const isNew = !threads.has(request.id);
  if (isNew) {
    threads.set(request.id, { request, messages: [] });
  }
  return isNew;
}

function beginningFor(
  item: AnyMessage["item"],
  thread: AnyThread | undefined,
): Pick<Thread, "comment"> | Pick<RequestThread, "request"> | undefined {
  if (item.motivation === "commenting") {
    return { comment: item };
  }
  const isToComment = thread !== undefined && !isAboutRequest(thread);
  return isResponse(item) && isToComment ? undefined : thread;
}

function addMessage({ threads }: Draft, id: string, message: AnyMessage): void {
  const { item } = message;
  const thread = threads.get(id);
  const beginning = beginningFor(item, thread);
  if (!beginning) {
    throw new Refused("comment-unknown", id);
  }
  const before: readonly AnyMessage[] = thread?.messages ?? [];
  const others = before.filter((one) => one.item.id !== item.id);
  const messages = [...others, message].toSorted((one, other) =>
    one.order < other.order ? -1 : 1,
  );
  threads.set(id, { ...beginning, messages } as AnyThread);
}

function sentBatch({ batches }: Draft, id: string): SentBatch {
  const batch = batches.get(id);
  if (!batch) {
    throw new Refused("batch-unknown", id);
  }
  return batch;
}

function addReceipt(draft: Draft, { batch, at }: Acknowledged): boolean {
  const isNew = (message: AnyMessage): boolean => isUnread(message) && message.batch === batch;
  const changed = [...sentBatch(draft, batch).threads].flatMap((id) => {
    const thread = draft.threads.get(id);
    return thread?.messages.some(isNew) ? [[id, thread] as const] : [];
  });
  for (const [id, thread] of changed) {
    const read = thread.messages.map((one) => (isNew(one) ? { ...one, readAt: at } : one));
    draft.threads.set(id, { ...thread, messages: read } as AnyThread);
  }
  return changed.length > 0;
}

function addCallouts({ explained }: Draft, fact: Explained): boolean {
  const page = pageAt(fact.page);
  const isNewer = fact.at > (explained.get(page)?.at ?? "");
  if (isNewer) {
    explained.set(page, fact);
  }
  return isNewer;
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

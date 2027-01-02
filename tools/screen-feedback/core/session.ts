import { pageOf } from "./about.ts";
import {
  type Item,
  newAgentReply,
  newBatch,
  newRequest,
  type Some,
  timeNow,
} from "./annotation.ts";
import { newCallout } from "./callout.ts";
import { changeThemes } from "./change-themes.ts";
import type {
  AgentSession,
  Heard,
  PersonSession,
  Places,
  Presence,
  Push,
  Storage,
} from "./contracts.ts";
import { contentOf, type Edit, isKnownTo, whatIsNewer } from "./edit.ts";
import { filesOf } from "./files.ts";
import type { Callout, Comment, LogEvent } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import {
  batchToReplyTo,
  commentThreads,
  emptyState,
  isSent,
  merge,
  mergeNew,
  newestSent,
  sentWithId,
  threadIdOf,
} from "./log.ts";
import type { OpenSettings } from "./open-settings.ts";
import { waitingBatches } from "./query.ts";
import type { Happened } from "./recent.ts";
import { Refused } from "./refused.ts";
import { whyNotSent } from "./sendable.ts";
import type { NumberedComment, Stored } from "./stored.ts";
import { newTab, whenEnded } from "./tab.ts";

export interface Reader {
  readonly itemsInBatch?: number;
  readonly keepsFiles?: "always" | "until-taken";
}

export async function openSession(
  storage: Storage,
  settings: OpenSettings,
  { itemsInBatch = Number.POSITIVE_INFINITY, keepsFiles = "always" }: Reader = {},
): Promise<{
  readonly openTab: (closed: AbortSignal) => PersonSession;
  readonly agent: AgentSession;
}> {
  const stored = await storage.load();
  let events = stored.events;
  let state = merge(emptyState, events);
  let { numberedComments, lastRead } = stored;
  const drafts = new Map(stored.drafts.map((item) => [item.id, item]));
  let presence: Presence = { isListening: false };
  const tabs = new Set<ReturnType<typeof newTab>>();
  let listener: PromiseWithResolvers<Heard> | undefined;
  let last: Promise<unknown> = Promise.resolve();

  const { sharing } = storage;

  function inOrder<Result>(step: () => Promise<Result>): Promise<Result> {
    const done = last.then(() =>
      sharing
        ? sharing.turn((news) => {
            if (news) {
              takeIn(news);
            }
            return step();
          })
        : step(),
    );
    last = done.catch(() => undefined);
    return done;
  }

  function tell(push: Push): void {
    for (const tab of tabs) {
      tab.tell(push);
    }
  }

  settings.onChange(() => tell({ type: "settings", settings: settings.now() }));

  function setPresence(now: Presence): void {
    presence = now;
    tell({ type: "presence", presence });
  }

  async function add(given: readonly LogEvent[]): Promise<readonly LogEvent[]> {
    const { state: next, added } = mergeNew(state, given);
    if (added.length > 0) {
      await storage.append(added);
      state = next;
      events = [...events, ...added];
    }
    return added;
  }
  async function record(...given: Some<LogEvent>): Promise<void> {
    for (const event of await add(given)) {
      tell({ type: "event", event: event });
    }
    offerBatches();
  }

  function offerBatches(): void {
    const [first, ...rest] = waitingBatches(state);
    if (first) {
      listener?.resolve({ type: "batches", batches: [first, ...rest] });
    }
  }

  function takeInDrafts(items: readonly Item[]): void {
    for (const item of items) {
      if (!isSame(item, drafts.get(item.id))) {
        drafts.set(item.id, item);
        tell({ type: "kept", item });
      }
    }
  }
  function takeIn(news: Stored): void {
    const [first] = events;
    const isCleared = first !== undefined && !isSame(first, news.events[0]);
    const added = isCleared ? [] : news.events.slice(events.length);
    const named = isCleared ? [] : news.numberedComments.slice(numberedComments.length);
    const readElsewhere = Object.entries(news.lastRead).filter(
      ([id, time]) => lastRead[id] !== time,
    );
    ({ events, numberedComments, lastRead } = news);
    if (isCleared) {
      state = merge(emptyState, events);
      tellReplaced();
    } else {
      state = merge(state, added);
    }
    for (const numbered of named) {
      tell({ type: "numbered", numbered });
    }
    takeInDrafts(news.drafts);
    for (const event of added) {
      tell({ type: "event", event: event });
    }
    const kept = new Set(news.drafts.map(({ id }) => id));
    for (const id of [...drafts.keys()].filter((one) => !kept.has(one))) {
      drafts.delete(id);
      tell({ type: "dropped", id });
    }
    for (const [comment, time] of isCleared ? [] : readElsewhere) {
      tell({ type: "read", comment, time });
    }
    offerBatches();
  }

  async function drop(id: string): Promise<void> {
    if (drafts.has(id)) {
      await storage.drop(id);
      drafts.delete(id);
      tell({ type: "dropped", id });
    }
  }

  async function giveNumber(item: Comment): Promise<NumberedComment | undefined> {
    if (numberedComments.some(({ comment }) => comment === item.id)) {
      return undefined;
    }
    const numbered = { comment: item.id, page: pageOf(item) };
    await storage.giveNumber(numbered);
    numberedComments = [...numberedComments, numbered];
    return numbered;
  }

  async function keep(edit: Edit<Item>): Promise<void> {
    const { item } = edit;
    const sent = newestSent(state, item);
    const newer = whatIsNewer(edit, drafts.get(item.id) ?? sent);
    if (newer === "both") {
      throw new Refused("changed-elsewhere", item.id);
    }
    if (newer === "edit") {
      await (contentOf(sent) === contentOf(item) ? drop(item.id) : store(item));
    }
  }
  async function store(given: Item): Promise<void> {
    const isChange = newestSent(state, given) !== undefined;
    const item = isChange ? { ...given, modified: timeAfter(state.latest) } : given;
    const numbered = item.motivation === "commenting" ? await giveNumber(item) : undefined;
    if (numbered) {
      tell({ type: "numbered", numbered });
    }
    await storage.keep(item);
    drafts.set(item.id, item);
    tell({ type: "kept", item });
  }

  async function send(ids: readonly string[]): Promise<void> {
    const items = [...new Set(ids)].flatMap((id) => drafts.get(id) ?? []);
    const [first, ...rest] = items.filter((item) => !isSent(state, item));
    if (first) {
      for (const item of [first, ...rest]) {
        const reason = whyNotSent(item, state, [first, ...rest]);
        if (reason) {
          throw new Refused(reason, item.id);
        }
      }
      await record(...batchesOf([first, ...rest]));
    }
    for (const { id } of items) {
      await drop(id);
    }
  }

  function batchesOf([first, ...rest]: Some<Item>): Some<LogEvent> {
    const begun = Date.parse(timeAfter(state.latest));
    const sent = (items: Some<Item>, after: number): LogEvent => ({
      type: "sent",
      batch: newBatch(items, new Date(begun + after).toISOString()),
    });
    const batches: Some<LogEvent> = [sent([first, ...rest.splice(0, itemsInBatch - 1)], 0)];
    for (let next = rest.shift(); next; next = rest.shift()) {
      batches.push(sent([next, ...rest.splice(0, itemsInBatch - 1)], batches.length));
    }
    return batches;
  }
  function refuseDrafts(isMeant: (item: Item) => boolean): void {
    const [first, ...others] = new Set([...drafts.values()].filter(isMeant).map(threadIdOf));
    if (first !== undefined) {
      throw new Refused("has-draft", first, others);
    }
  }

  async function withdraw(id: string): Promise<void> {
    const sent = sentWithId(state, id);
    if (!sent) {
      throw new Refused("comment-unknown", id);
    }
    refuseDrafts((item) => item.id === id || threadIdOf(item) === id);
    if (sent["sf:status"] !== "withdrawn") {
      const modified = timeAfter(state.latest);
      const withdrawn = { ...sent, modified, "sf:status": "withdrawn" } as const;
      await record({ type: "sent", batch: newBatch([withdrawn], modified) });
    }
  }

  async function clear(): Promise<void> {
    refuseDrafts((item) => state.threads.has(threadIdOf(item)));
    await storage.clearLog();
    state = emptyState;
    events = [];
    lastRead = {};
    tellReplaced();
  }
  function tellReplaced(): void {
    tell({ type: "replaced", events, numberedComments, lastRead });
  }
  async function noteRead(comment: string, time: string): Promise<void> {
    if (state.threads.has(comment) && time > (lastRead[comment] ?? "")) {
      await storage.keepLastRead(comment, time);
      lastRead = { ...lastRead, [comment]: time };
      tell({ type: "read", comment, time });
    }
  }

  async function numberSent(): Promise<void> {
    for (const { comment } of commentThreads(state)) {
      await giveNumber(comment);
    }
  }
  async function followLog(): Promise<void> {
    for (const item of [...drafts.values()].filter((one) => isSent(state, one))) {
      await (isSame(newestSent(state, item), item) ? drop(item.id) : store(item));
    }
  }
  await inOrder(async () => {
    await numberSent();
    await followLog();
    for (const item of drafts.values()) {
      await (item.motivation === "commenting" && giveNumber(item));
    }
  });
  sharing?.onNews(() => void inOrder(async () => undefined).catch(() => undefined));

  const said =
    keepsFiles === "always"
      ? events.flatMap((event) => (event.type === "sent" ? event.batch.first.items : []))
      : waitingBatches(state).flatMap(({ items }) => items);
  await storage.keepOnlyFiles(new Set([...said, ...drafts.values()].flatMap(filesOf)));

  function agentWasHere(step?: Presence["step"]): void {
    setPresence({
      isListening: listener !== undefined,
      lastHeard: timeNow(),
      ...(step && { step }),
    });
  }

  const isRecorded = (name: Happened["name"]): boolean => settings.now().now[name];
  const placesNow = (): Places => Object.assign({}, ...[...tabs].map((tab) => tab.places()));

  return {
    openTab(closed) {
      const tab = newTab();
      tabs.add(tab);
      whenEnded(closed, () => tabs.delete(tab));
      return {
        setWriting: tab.setWriting,
        setUnsaved: tab.setUnsaved,
        useTool: tab.useTool,
        isRecorded,
        tellHappened(happened) {
          if (isRecorded(happened.name)) {
            tab.tellHappened(happened);
          }
        },
        hide: tab.hide,
        filter: tab.filter,
        sort: tab.sort,
        markRead: (comment, time) => inOrder(() => noteRead(comment, time)),
        passMark: tab.passMark,
        passMoved: tab.passMoved,
        passPlaces: tab.passPlaces,
        pass: tab.pass,
        set: async (name, value) => settings.set("user", name, value),
        changeThemes: async (change) => changeThemes(settings, change),
        open: (hear, signal) =>
          tab.open(hear, signal, {
            events: events,
            drafts: [...drafts.values()],
            numberedComments,
            lastRead,
            presence,
            settings: settings.now(),
          }),
        keep: (edit) =>
          inOrder(async () => {
            await keep(edit);
            tab.kept(edit);
          }),
        drop: (edit) =>
          inOrder(async () => {
            const stored = drafts.get(edit.item.id);
            if (stored && isKnownTo(edit, stored)) {
              await drop(stored.id);
              tab.dropped(stored.id);
            }
          }),
        keepFile: storage.keepFile,
        readFile: (id) => storage.readFile(id, limits.previewBytes),
        send: (ids) => inOrder(() => send(ids)),
        loaded: tab.loaded,
        withdraw: (id) => inOrder(() => withdraw(id)),
        clear: () => inOrder(clear),
      };
    },
    agent: {
      opens: () => agentWasHere(presence.step),
      read: () =>
        inOrder(async () => ({
          events,
          numberedComments,
          draftCount: drafts.size,
          ...sinceWhen(drafts.values()),
          isEditorOpen: [...tabs].some((tab) => tab.isEditorOpen()),
          places: placesNow(),
        })),
      async listen(signal) {
        listener?.resolve({ type: "replaced" });
        const own = Promise.withResolvers<Heard>();
        listener = own;
        agentWasHere();
        offerBatches();
        const stop = (): void => own.resolve({ type: "stopped" });
        signal.addEventListener("abort", stop, { once: true });
        if (signal.aborted) {
          stop();
        }
        const heard = await own.promise;
        signal.removeEventListener("abort", stop);
        if (listener === own) {
          listener = undefined;
          agentWasHere(presence.step);
        }
        return heard;
      },
      waiting: () => waitingBatches(state),
      acknowledge: (batch) =>
        inOrder(async () => {
          await record({ type: "acknowledged", batch, at: timeAfter(state.latest) });
          agentWasHere();
        }),
      tellProgress: (words) => inOrder(async () => agentWasHere({ text: words, at: timeNow() })),
      reply: ([first, ...rest]) =>
        inOrder(async () => {
          let { latest } = state;
          const answered = (given: typeof first): LogEvent => {
            latest = timeAfter(latest);
            return {
              type: "replied",
              batch: batchToReplyTo(state, given.comment),
              reply: newAgentReply(given, latest),
            };
          };
          await record(answered(first), ...rest.map(answered));
          agentWasHere();
        }),
      takeReply: ({ id, inReplyTo, ...said }) =>
        inOrder(async () => {
          const created = timeAfter(state.latest);
          for (const comment of state.batches.get(inReplyTo)?.threads ?? []) {
            const reply = { ...newAgentReply({ comment, ...said }, created), id };
            await record({ type: "replied", batch: inReplyTo, reply });
          }
        }),
      request: (page, given) =>
        inOrder(async () => {
          const request = newRequest(page, given, timeAfter(state.latest));
          await record({ type: "requested", request });
          agentWasHere(presence.step);
          return request;
        }),
      withdraw: (request) =>
        inOrder(async () => {
          await record({ type: "request-withdrawn", request, at: timeAfter(state.latest) });
          agentWasHere(presence.step);
        }),
      async showCallouts(page, given) {
        let callouts: Callout[] = [];
        await inOrder(async () => {
          const at = timeAfter(state.latest);
          callouts = given.map((one) => newCallout(one, page, at));
          await record({ type: "callouts-replaced", page, at, callouts });
          agentWasHere(presence.step);
        });
        return callouts;
      },
      tellNewVersion() {
        for (const tab of tabs) {
          tab.changed();
        }
        agentWasHere(presence.step);
      },
      async import(given) {
        let count = 0;
        await inOrder(async () => {
          count = (await add(given)).length;
          if (count > 0) {
            await numberSent();
            tellReplaced();
            await followLog();
            offerBatches();
          }
        });
        return count;
      },
      clear: () =>
        inOrder(async () => {
          const [waiting] = waitingBatches(state);
          if (waiting) {
            throw new Refused("batch-not-acknowledged", waiting.id);
          }
          await clear();
        }),
    },
  };
}

function sinceWhen(items: Iterable<Item>): { readonly draftsSince?: string } {
  const times = [...items].map(({ created, modified }) => Date.parse(modified ?? created));
  return times.length === 0 ? {} : { draftsSince: new Date(Math.min(...times)).toISOString() };
}
const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);
const timeAfter = (latest: string): string =>
  new Date(Math.max(Date.now(), Date.parse(latest) + 1)).toISOString();

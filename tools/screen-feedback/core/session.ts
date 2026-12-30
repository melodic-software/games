import { pageOf } from "./about.ts";
import { newAnswer, newBatch, type Some, timeNow } from "./annotation.ts";
import { letterOf, newCallout } from "./callout.ts";
import { isWorthSending } from "./compose.ts";
import type {
  AgentSession,
  Heard,
  PersonSession,
  Places,
  Presence,
  Push,
  Storage,
} from "./contracts.ts";
import type { Callout, Comment, Fact, Reply } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { batchToAnswer, emptyState, isSent, merge, type State, versionSent } from "./log.ts";
import type { OpenSettings } from "./open-settings.ts";
import { isProven } from "./proof.ts";
import { waitingBatches } from "./query.ts";
import { Refused } from "./refused.ts";
import { newTab } from "./tab.ts";

/** The one place that checks and orders what the person and the agent do. */
export async function openSession(
  storage: Storage,
  settings: OpenSettings,
): Promise<{
  readonly openTab: () => PersonSession;
  readonly agent: AgentSession;
}> {
  const stored = await storage.load();
  let facts = stored.facts;
  let state = merge(emptyState, facts);
  let { numberedComments } = stored;
  const unsent = new Map(stored.unsent.map((item) => [item.id, item]));
  let presence: Presence = { isListening: false, lastHeard: timeNow() };
  const tabs = new Set<ReturnType<typeof newTab>>();
  const lookedFor = new EventTarget();
  let listener: PromiseWithResolvers<Heard> | undefined;
  let last: Promise<unknown> = Promise.resolve();

  function inOrder(step: () => Promise<void>): Promise<void> {
    const done = last.then(step);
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

  async function record(...added: Some<Fact>): Promise<void> {
    const next = merge(state, added);
    if (next === state) {
      return;
    }
    await storage.append(added);
    state = next;
    facts = [...facts, ...added];
    for (const fact of added) {
      tell({ type: "fact", fact });
    }
    offerBatches();
  }

  function offerBatches(): void {
    const [first, ...rest] = waitingBatches(state);
    if (first) {
      listener?.resolve({ type: "batches", batches: [first, ...rest] });
    }
  }

  async function drop(id: string): Promise<void> {
    if (unsent.has(id)) {
      await storage.drop(id);
      unsent.delete(id);
      tell({ type: "dropped", id });
    }
  }

  async function giveNumber(item: Comment): Promise<void> {
    if (!numberedComments.some(({ comment }) => comment === item.id)) {
      const numbered = { comment: item.id, page: pageOf(item) };
      await storage.giveNumber(numbered);
      numberedComments = [...numberedComments, numbered];
      tell({ type: "numbered", numbered });
    }
  }

  async function keep(given: Comment | Reply): Promise<void> {
    const isChange = versionSent(state, given) !== undefined;
    const item = isChange ? { ...given, modified: timeAfter(state.latest) } : given;
    if (item.motivation === "commenting") {
      await giveNumber(item);
    }
    await storage.keep(item);
    unsent.set(item.id, item);
    tell({ type: "kept", item });
  }

  async function send(ids: readonly string[]): Promise<void> {
    const items = [...new Set(ids)].flatMap((id) => unsent.get(id) ?? []);
    const [first, ...rest] = items.filter((item) => !isSent(state, item));
    if (first) {
      const batch = newBatch([first, ...rest], timeAfter(state.latest));
      const next = merge(state, [{ type: "sent", batch }]);
      for (const item of batch.first.items) {
        refuseUnsendable(item, next);
      }
      await record({ type: "sent", batch });
    }
    for (const { id } of items) {
      await drop(id);
    }
  }

  // Why: the program may have ended between the two steps of sending.
  for (const item of [...unsent.values()].filter((one) => isSent(state, one))) {
    await drop(item.id);
  }

  // Why: a store of an earlier version has comments without a page.
  for (const { comment } of state.threads.values()) {
    await giveNumber(comment);
  }
  for (const item of unsent.values()) {
    await (item.motivation === "commenting" && giveNumber(item));
  }

  function agentWasHere(step?: Presence["step"]): void {
    setPresence({
      isListening: listener !== undefined,
      lastHeard: timeNow(),
      ...(step && { step }),
    });
  }

  const placesNow = (): Places => Object.assign({}, ...[...tabs].map((tab) => tab.places()));

  return {
    openTab() {
      const tab = newTab();
      tabs.add(tab);
      return {
        setWriting: tab.setWriting,
        useTool: tab.useTool,
        passMark: tab.passMark,
        passMoved: tab.passMoved,
        passFrameMoved: tab.passFrameMoved,
        passStyle: tab.passStyle,
        passPlaces(places) {
          tab.passPlaces(places);
          lookedFor.dispatchEvent(new Event("looked"));
        },
        goTo: tab.goTo,
        set: async (name, value) => settings.set("person", name, value),
        open: (hear, signal) =>
          tab.open(hear, signal, {
            facts,
            unsent: [...unsent.values()],
            numberedComments,
            presence,
            settings: settings.now(),
          }),
        keep: (item) => inOrder(() => keep(item)),
        drop: (id) => inOrder(() => drop(id)),
        send: (ids) => inOrder(() => send(ids)),
      };
    },
    agent: {
      opens: () => agentWasHere(presence.step),
      read: async () => ({
        facts,
        numberedComments,
        unsentCount: unsent.size,
        isEditorOpen: [...tabs].some((tab) => tab.isEditorOpen()),
        places: placesNow(),
      }),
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
      acknowledge: (batch) =>
        inOrder(async () => {
          await record({
            type: "acknowledged",
            batch,
            at: timeAfter(state.latest),
          });
          agentWasHere();
        }),
      work: (words) => inOrder(async () => agentWasHere({ words, at: timeNow() })),
      answer: ([first, ...rest]) =>
        inOrder(async () => {
          const answered = (given: typeof first): Fact => ({
            type: "answered",
            batch: batchToAnswer(state, given.comment),
            answer: newAnswer(given, timeAfter(state.latest)),
          });
          await record(answered(first), ...rest.map(answered));
          agentWasHere();
        }),
      async explain(page, given) {
        const unproven = given.findIndex((one) => !isProven(one));
        if (unproven >= 0) {
          throw new Refused("not-proven", letterOf(unproven));
        }
        let callouts: Callout[] = [];
        await inOrder(async () => {
          const at = timeAfter(state.latest);
          callouts = given.map((one) => newCallout(one, page, at));
          await record({ type: "explained", page, at, callouts });
          agentWasHere(presence.step);
        });
        return callouts;
      },
      placesOf: (targets, signal) =>
        new Promise((resolve) => {
          const over = new AbortController();
          function look(): void {
            const places = placesNow();
            if (signal.aborted || targets.every((id) => (places[id] ?? "gone") !== "gone")) {
              over.abort();
              resolve(places);
            }
          }
          lookedFor.addEventListener("looked", look, { signal: over.signal });
          signal.addEventListener("abort", look, { signal: over.signal });
          look();
        }),
    },
  };
}

// Why: facts can come within the same millisecond, or after the clock was set back.
const timeAfter = (latest: string): string =>
  new Date(Math.max(Date.now(), Date.parse(latest) + 1)).toISOString();

function refuseUnsendable(item: Comment | Reply, { threads }: State): void {
  if (!isWorthSending(item)) {
    throw new Refused("nothing-said", item.id);
  }
  const written = item.body.filter((one) => !("purpose" in one && one.purpose === "editing"));
  if (written.some((one) => "value" in one && one.value.length > limits.letters)) {
    throw new Refused("too-long", item.id);
  }
  const isLiveReply = item.motivation === "replying" && item["sf:status"] !== "withdrawn";
  if (isLiveReply && threads.get(item.target[0])?.comment["sf:status"] === "withdrawn") {
    throw new Refused("comment-withdrawn", item.id);
  }
}

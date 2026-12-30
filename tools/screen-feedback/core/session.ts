import { newAnswer, newBatch, type Some, timeNow } from "./annotation.ts";
import { isWorthSending } from "./compose.ts";
import type { AgentSession, Heard, PersonSession, Presence, Push, Storage } from "./contracts.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { emptyState, isSent, merge, versionSent } from "./log.ts";
import { waitingBatches } from "./query.ts";
import { Refused } from "./refused.ts";
import { newTab } from "./tab.ts";

/** The one place that checks and orders what the person and the agent do. */
export async function openSession(
  storage: Storage,
): Promise<{ readonly openTab: () => PersonSession; readonly agent: AgentSession }> {
  const stored = await storage.load();
  let facts = stored.facts;
  let state = merge(emptyState, facts);
  let numbers = stored.numbers;
  const unsent = new Map(stored.unsent.map((item) => [item.id, item]));
  let presence: Presence = { isListening: false };
  const tabs = new Set<ReturnType<typeof newTab>>();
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

  async function giveNumber(comment: string): Promise<void> {
    if (!numbers.includes(comment)) {
      await storage.giveNumber(comment);
      numbers = [...numbers, comment];
      tell({ type: "numbered", comment });
    }
  }

  async function keep(given: Comment | Reply): Promise<void> {
    const sent = versionSent(state, given);
    const item = sent ? { ...given, modified: timeAfter(sent) } : given;
    if (item.motivation === "commenting") {
      await giveNumber(item.id);
    }
    await storage.keep(item);
    unsent.set(item.id, item);
    tell({ type: "kept", item });
  }

  async function send(ids: readonly string[]): Promise<void> {
    const [first, ...rest] = ids.flatMap((id) => unsent.get(id) ?? []);
    if (first) {
      const items: Some<Comment | Reply> = [first, ...rest];
      items.forEach(refuseUnsendable);
      await record({ type: "sent", batch: newBatch(items) });
      for (const { id } of items) {
        await drop(id);
      }
    }
  }

  // Why: the program may have ended between the two steps of sending.
  for (const item of [...unsent.values()].filter((one) => isSent(state, one))) {
    await drop(item.id);
  }

  function agentWasHere(): void {
    if (!listener) {
      setPresence({ isListening: false, lastHeard: timeNow() });
    }
  }

  return {
    openTab() {
      const tab = newTab();
      tabs.add(tab);
      return {
        openEditor: tab.openEditor,
        passMark: tab.passMark,
        note: tab.note,
        open: (hear, signal) =>
          tab.open(hear, signal, { facts, unsent: [...unsent.values()], numbers, presence }),
        keep: (item) => inOrder(() => keep(item)),
        drop: (id) => inOrder(() => drop(id)),
        send: (ids) => inOrder(() => send(ids)),
      };
    },
    agent: {
      read: async () => ({
        facts,
        numbers,
        unsentCount: unsent.size,
        isEditorOpen: [...tabs].some((tab) => tab.isEditorOpen()),
      }),
      async listen(signal) {
        listener?.resolve({ type: "replaced" });
        const own = Promise.withResolvers<Heard>();
        listener = own;
        setPresence({ isListening: true });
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
          agentWasHere();
        }
        return heard;
      },
      acknowledge: (batch) =>
        inOrder(async () => {
          await record({ type: "acknowledged", batch, at: timeNow() });
          agentWasHere();
        }),
      answer: ([first, ...rest]) =>
        inOrder(async () => {
          const answered = (given: typeof first): Fact => ({
            type: "answered",
            answer: newAnswer(given),
          });
          await record(answered(first), ...rest.map(answered));
          agentWasHere();
        }),
    },
  };
}

// Why: a change can come within the same millisecond, or after the clock was set back.
const timeAfter = (version: string): string =>
  new Date(Math.max(Date.now(), Date.parse(version) + 1)).toISOString();

function refuseUnsendable(item: Comment | Reply): void {
  if (!isWorthSending(item)) {
    throw new Refused("nothing-said", item.id);
  }
  if (item.body.some((one) => "value" in one && one.value.length > limits.letters)) {
    throw new Refused("too-long", item.id);
  }
}

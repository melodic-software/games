import type { AgentSession } from "./contracts.ts";
import type { WaitingBatch } from "./query.ts";

/**
 * What became of a batch on its way. One that is taken can have left out pictures. One that is refused will never be taken as it is. Where it is
 * unknown whether it was taken, it is sent again under the same id.
 */
export type Arrival =
  | { readonly is: "taken"; readonly hasLeftOut?: boolean }
  | { readonly is: "refused" }
  | { readonly is: "unknown" }
  | { readonly is: "denied" }
  | { readonly is: "full"; readonly until?: string };
type Trouble = Exclude<Arrival, { readonly is: "taken" | "refused" }>;
type Full = Extract<Arrival, { readonly is: "full" }>;

/** Someone who takes batches and gives no answers. Whoever gets one id twice counts it once. */
export interface Delivery {
  /** When the page is being left, what cannot outlive it goes later. */
  send(batch: WaitingBatch, isLeaving: boolean): Promise<Arrival>;
  /** Whether its words would go on when the page is gone. That depends on what is on its way already. */
  outlivesPage(batch: WaitingBatch): boolean;
}
export interface Deliveries {
  readonly isSending: boolean;
  /** Why the rest still waits. */
  readonly trouble?: Trouble;
  /** Ids of batches that wait and are not sent by themselves until the next start. */
  readonly refused: readonly string[];
  /** Ids of batches that this page has sent without all of their pictures. */
  readonly incomplete: readonly string[];
}

/**
 * What was sent and has no answer yet, by all windows of this browser. It is read and written at once,
 * so a page that is just being closed can still use it, and the next one finds it.
 */
export interface OnTheWay {
  /** Until then an answer can come, and it must not be sent again. The time is that of Date.now(). */
  until(batch: string): number | undefined;
  begin(batch: string): void;
  end(batch: string): void;
}

interface Given {
  readonly agent: Pick<AgentSession, "read" | "waiting" | "acknowledge">;
  readonly delivery: Delivery;
  readonly onTheWay: OnTheWay;
  // Why: two windows that sent the same batch at one moment could both be counted.
  readonly alone: <Result>(act: () => Promise<Result>) => Promise<Result>;
  readonly changed: (now: Deliveries) => void;
}

// Why: a timer cannot wait longer, and would end at once. It is then set again.
const longestTimer = 2 ** 31 - 1;

/**
 * Stands in the place of an agent that is not there: it takes what waits and hands it on, one after
 * another. When the service says until when it takes no more, nothing is sent before that moment, and
 * the rest goes on by itself then. When the page may be going away, all that waits goes out at once.
 */
export function openDeliveries({ agent, delivery, onTheWay, alone, changed }: Given) {
  const refused = new Set<string>();
  const incomplete = new Set<string>();
  const sentHere = new Map<string, Promise<Trouble | undefined>>();
  let last: Promise<void> = Promise.resolve();
  let next: Promise<void> | undefined;
  let full: Full | undefined;
  let goingOn: ReturnType<typeof setTimeout> | undefined;

  const isAskedToWait = (): boolean =>
    full?.until !== undefined && Date.parse(full.until) > Date.now();
  const sentElsewhere = ({ id }: WaitingBatch): boolean =>
    !sentHere.has(id) && onTheWay.until(id) !== undefined;

  async function settle({ id }: WaitingBatch, arriving: Promise<Arrival>) {
    try {
      const arrival = await arriving;
      if (arrival.is === "taken") {
        if (arrival.hasLeftOut) {
          incomplete.add(id);
        }
        await agent.acknowledge(id);
        return undefined;
      }
      if (arrival.is === "refused") {
        refused.add(id);
        return undefined;
      }
      full = arrival.is === "full" ? arrival : full;
      return arrival;
    } catch {
      // Why: when the storage fails, it may have been taken without anybody having noted it.
      return { is: "unknown" } as const;
    } finally {
      onTheWay.end(id);
      sentHere.delete(id);
    }
  }
  function send(batch: WaitingBatch, isLeaving = false): Promise<Trouble | undefined> {
    onTheWay.begin(batch.id);
    const settled = settle(batch, delivery.send(batch, isLeaving));
    sentHere.set(batch.id, settled);
    changed({ isSending: true, refused: [...refused], incomplete: [...incomplete] });
    return settled;
  }

  function forgetRefused(): void {
    // Why: a comment that was refused and then changed waits in a batch of its own.
    const isWaiting = new Set(agent.waiting().map(({ id }) => id));
    for (const id of [...refused].filter((one) => !isWaiting.has(one))) {
      refused.delete(id);
    }
  }
  async function sendAll(): Promise<Trouble | undefined> {
    for (;;) {
      await agent.read();
      forgetRefused();
      const batch = agent.waiting().find((one) => !(refused.has(one.id) || sentElsewhere(one)));
      if (!batch) {
        return undefined;
      }
      if (isAskedToWait()) {
        return full;
      }
      const trouble = await (sentHere.get(batch.id) ?? send(batch));
      if (trouble) {
        // Why: another window goes on as soon as this one ends.
        const others = await Promise.all(sentHere.values());
        return others.find((one) => one?.is === "full") ?? trouble;
      }
    }
  }
  async function deliver(): Promise<void> {
    clearTimeout(goingOn);
    const trouble = await alone(sendAll).catch((): Trouble => ({ is: "unknown" }));
    full = trouble?.is === "full" ? trouble : undefined;
    const elsewhere = agent.waiting().filter(sentElsewhere);
    const times = [
      ...(full?.until === undefined ? [] : [Date.parse(full.until)]),
      ...elsewhere.flatMap(({ id }) => onTheWay.until(id) ?? []),
    ].filter((time) => time > Date.now());
    if (times.length > 0) {
      const left = Math.min(...times) - Date.now();
      goingOn = setTimeout(() => void deliverNext(), Math.min(left, longestTimer));
    }
    changed({
      isSending: !trouble && elsewhere.length > 0,
      refused: [...refused],
      incomplete: [...incomplete],
      ...(trouble && { trouble }),
    });
  }
  // Why: one that has not begun yet takes everything that waits by then.
  function deliverNext(): Promise<void> {
    next ??= last.then(() => {
      next = undefined;
      return deliver();
    });
    last = next;
    return next;
  }
  return {
    deliver: deliverNext,
    tryAgain(): Promise<void> {
      refused.clear();
      return deliverNext();
    },
    sendBeforeLeaving(): void {
      if (full) {
        return;
      }
      for (const batch of agent.waiting()) {
        const isGoing = sentHere.has(batch.id) || sentElsewhere(batch);
        if (!(isGoing || refused.has(batch.id)) && delivery.outlivesPage(batch)) {
          void send(batch, true);
        }
      }
      if (sentHere.size > 0) {
        void deliverNext();
      }
    },
  };
}

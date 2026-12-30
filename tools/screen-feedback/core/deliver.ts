import type { AgentSession } from "./contracts.ts";
import { emptyState, merge } from "./log.ts";
import { type WaitingBatch, waitingBatches } from "./query.ts";

/**
 * What became of a batch on its way. One that is refused will never be taken as it is. Where it is
 * unknown whether it was taken, it is sent again under the same id.
 */
export type Arrival =
  | { readonly is: "taken" }
  | { readonly is: "refused" }
  | { readonly is: "unknown" }
  | { readonly is: "denied" }
  | { readonly is: "full"; readonly until?: string };
type Trouble = Exclude<Arrival, { readonly is: "taken" | "refused" }>;
type Full = Extract<Arrival, { readonly is: "full" }>;

/** Someone who takes batches and gives no answers. Whoever gets one id twice counts it once. */
export interface Delivery {
  send(batch: WaitingBatch): Promise<Arrival>;
}
export interface Deliveries {
  readonly isSending: boolean;
  /** Why the rest still waits. */
  readonly trouble?: Trouble;
  /** Ids of batches that wait and are not sent by themselves until the next start. */
  readonly refused: readonly string[];
}

interface Given {
  readonly agent: Pick<AgentSession, "read" | "acknowledge">;
  readonly delivery: Delivery;
  // Why: two windows that sent the same batch at one moment could both be counted.
  readonly alone: <Result>(act: () => Promise<Result>) => Promise<Result>;
  readonly changed: (now: Deliveries) => void;
}

// Why: a timer cannot wait longer, and would end at once. It is then set again.
const longestTimer = 2 ** 31 - 1;

/**
 * Stands in the place of an agent that is not there: it takes what waits and hands it on, one after
 * another. When the service says until when it takes no more, nothing is sent before that moment, and
 * the rest goes on by itself then.
 */
export function openDeliveries({ agent, delivery, alone, changed }: Given) {
  const refused = new Set<string>();
  let last: Promise<void> = Promise.resolve();
  let next: Promise<void> | undefined;
  let full: Full | undefined;
  let goingOn: ReturnType<typeof setTimeout> | undefined;

  const millisecondsLeft = (): number =>
    full?.until === undefined ? 0 : Date.parse(full.until) - Date.now();

  async function nextBatch(): Promise<WaitingBatch | undefined> {
    const { facts } = await agent.read();
    const waiting = waitingBatches(merge(emptyState, facts));
    // Why: a comment that was refused and then changed waits in a batch of its own.
    const isWaiting = new Set(waiting.map(({ id }) => id));
    for (const id of [...refused].filter((one) => !isWaiting.has(one))) {
      refused.delete(id);
    }
    return waiting.find(({ id }) => !refused.has(id));
  }
  async function sendAll(): Promise<Trouble | undefined> {
    for (let batch = await nextBatch(); batch; batch = await nextBatch()) {
      if (millisecondsLeft() > 0) {
        return full;
      }
      changed({ isSending: true, refused: [...refused] });
      const arrival = await delivery.send(batch);
      if (arrival.is === "taken") {
        await agent.acknowledge(batch.id);
      } else if (arrival.is === "refused") {
        refused.add(batch.id);
      } else {
        return arrival;
      }
    }
    return undefined;
  }
  async function deliver(): Promise<void> {
    clearTimeout(goingOn);
    // Why: when the storage fails, a batch may have been taken without anybody having noted it.
    const trouble = await alone(sendAll).catch((): Trouble => ({ is: "unknown" }));
    full = trouble?.is === "full" ? trouble : undefined;
    const left = millisecondsLeft();
    if (left > 0) {
      goingOn = setTimeout(() => void deliverNext(), Math.min(left, longestTimer));
    }
    changed({ isSending: false, refused: [...refused], ...(trouble && { trouble }) });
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
  };
}

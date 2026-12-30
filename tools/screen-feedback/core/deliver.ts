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

/** Stands in the place of an agent that is not there: it takes what waits and hands it on. */
export function openDeliveries({ agent, delivery, alone, changed }: Given) {
  const refused = new Set<string>();
  let last: Promise<void> = Promise.resolve();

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
    // Why: when the storage fails, a batch may have been taken without anybody having noted it.
    const trouble = await alone(sendAll).catch((): Trouble => ({ is: "unknown" }));
    changed({ isSending: false, refused: [...refused], ...(trouble && { trouble }) });
  }
  function deliverNext(): Promise<void> {
    last = last.then(deliver);
    return last;
  }
  return {
    deliver: deliverNext,
    tryAgain(): Promise<void> {
      refused.clear();
      return deliverNext();
    },
  };
}

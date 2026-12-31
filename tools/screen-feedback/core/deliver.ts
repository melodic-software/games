import type { AgentSession } from "./contracts.ts";
import type { WaitingBatch } from "./query.ts";

export type Arrival =
  | { readonly is: "taken"; readonly hasLeftOut?: boolean }
  | { readonly is: "refused" }
  | { readonly is: "unknown" }
  | { readonly is: "denied" }
  | { readonly is: "full"; readonly until?: string };
type Trouble = Exclude<Arrival, { readonly is: "taken" | "refused" }>;
type Full = Extract<Arrival, { readonly is: "full" }>;

export const patienceMilliseconds = 30_000;
/** "send" settles within the 30 seconds of patienceMilliseconds. After that the batch is sent again. */
export interface Delivery {
  send(batch: WaitingBatch, isLeaving: boolean): Promise<Arrival>;
  outlivesPage(batch: WaitingBatch): boolean;
}
export interface Deliveries {
  readonly isSending: boolean;
  readonly trouble?: Trouble;
  readonly refused: readonly string[];
  readonly incomplete: readonly string[];
}

export interface OnTheWay {
  until(batch: string): number | undefined;
  begin(batch: string): void;
  end(batch: string): void;
}

interface Given {
  readonly agent: Pick<AgentSession, "read" | "waiting" | "acknowledge">;
  readonly delivery: Delivery;
  readonly onTheWay: OnTheWay;
  readonly alone: <Result>(act: () => Promise<Result>) => Promise<Result>;
  readonly changed: (now: Deliveries) => void;
}

const longestTimer = 2 ** 31 - 1;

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

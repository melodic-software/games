import type { DeliveredReply, Item } from "./annotation.ts";
import type { AgentSession } from "./contracts.ts";
import { threadIdOf } from "./log.ts";
import type { WaitingBatch } from "./query.ts";

export type Arrival =
  | { readonly status: "accepted"; readonly hasLeftOut?: boolean }
  | { readonly status: "refused" }
  | { readonly status: "unknown" }
  | { readonly status: "unauthorized" }
  | { readonly status: "rate-limited"; readonly retryAfter?: string };
type Trouble = Exclude<Arrival, { readonly status: "accepted" | "refused" }>;
type RateLimited = Extract<Arrival, { readonly status: "rate-limited" }>;

export const patienceMilliseconds = 30_000;
interface Waiting {
  readonly id: string;
  readonly item: Item;
  readonly request?: string;
}
/**
 * "send" gives a request up after the 30 seconds of patienceMilliseconds, or later when its pictures
 * need longer on a slow line. Then the same is sent again, with the same "id". What the person
 * changes and sends later has another one. "request" is the id that the author gave the request that
 * an answer or a question belongs to. A delivery that also brings replies has "onReply": it calls
 * "hear" with each reply to what this person sent, and with nobody else's. The same reply can come
 * again and is shown once. A reply to what this browser did not send is not shown.
 */
export interface Delivery {
  send(one: Waiting, isLeaving: boolean): Promise<Arrival>;
  outlivesPage(one: Waiting): boolean;
  onReply?(hear: (reply: DeliveredReply) => void): void;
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

function waitingIn({ id, items: [item, ...others], requests }: WaitingBatch): Waiting {
  if (others.length > 0) {
    throw new Error("A delivery needs a session that puts each item into a batch of its own.");
  }
  const request = requests.get(threadIdOf(item));
  return { id, item, ...(request !== undefined && { request }) };
}

export function openDeliveries({ agent, delivery, onTheWay, alone, changed }: Given) {
  const refused = new Set<string>();
  const incomplete = new Set<string>();
  const sentHere = new Map<string, Promise<Trouble | undefined>>();
  let last: Promise<void> = Promise.resolve();
  let next: Promise<void> | undefined;
  let limited: RateLimited | undefined;
  let goingOn: ReturnType<typeof setTimeout> | undefined;

  const isAskedToWait = (): boolean =>
    limited?.retryAfter !== undefined && Date.parse(limited.retryAfter) > Date.now();
  const sentElsewhere = ({ id }: Pick<Waiting, "id">): boolean =>
    !sentHere.has(id) && onTheWay.until(id) !== undefined;

  async function settle({ id }: Waiting, arriving: Promise<Arrival>) {
    try {
      const arrival = await arriving;
      if (arrival.status === "accepted") {
        if (arrival.hasLeftOut) {
          incomplete.add(id);
        }
        await agent.acknowledge(id);
        return undefined;
      }
      if (arrival.status === "refused") {
        refused.add(id);
        return undefined;
      }
      limited = arrival.status === "rate-limited" ? arrival : limited;
      return arrival;
    } catch {
      return { status: "unknown" } as const;
    } finally {
      onTheWay.end(id);
      sentHere.delete(id);
    }
  }
  function send(one: Waiting, isLeaving = false): Promise<Trouble | undefined> {
    onTheWay.begin(one.id);
    const settled = settle(one, delivery.send(one, isLeaving));
    sentHere.set(one.id, settled);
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
        return limited;
      }
      const trouble = await (sentHere.get(batch.id) ?? send(waitingIn(batch)));
      if (trouble) {
        const others = await Promise.all(sentHere.values());
        return others.find((one) => one?.status === "rate-limited") ?? trouble;
      }
    }
  }
  async function deliver(): Promise<void> {
    clearTimeout(goingOn);
    const trouble = await alone(sendAll).catch((): Trouble => ({ status: "unknown" }));
    limited = trouble?.status === "rate-limited" ? trouble : undefined;
    const elsewhere = agent.waiting().filter(sentElsewhere);
    const times = [
      ...(limited?.retryAfter === undefined ? [] : [Date.parse(limited.retryAfter)]),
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
      if (limited) {
        return;
      }
      for (const one of agent.waiting().map(waitingIn)) {
        const isGoing = sentHere.has(one.id) || sentElsewhere(one);
        if (!(isGoing || refused.has(one.id)) && delivery.outlivesPage(one)) {
          void send(one, true);
        }
      }
      if (sentHere.size > 0) {
        void deliverNext();
      }
    },
  };
}

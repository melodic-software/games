import { errorIn } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import type { Asked, DocumentSession, Outcome } from "../../core/wire.ts";
import type { Around } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";

const nextTryMilliseconds = 1000;
const nameOfTab = "screen-feedback tab";

/**
 * The session of the person, reached through the server that the page came from. What does not
 * arrive is asked again when the server is back. Each request can come twice without harm.
 */
export function sessionOverHttp(address: string, { connected }: Around): DocumentSession {
  const session = new URL(address);
  session.searchParams.set("tab", tabNow());
  let source: EventSource | undefined;
  let nextTry: ReturnType<typeof setTimeout> | undefined;
  let ready = Promise.withResolvers<void>();
  let last: Promise<unknown> = Promise.resolve();
  let hear: ((push: Push) => void) | undefined;

  function connect(): void {
    nextTry = undefined;
    session.searchParams.set("page", location.href);
    source = new EventSource(session);
    source.onopen = () => {
      connected(true);
      ready.resolve();
    };
    source.onmessage = ({ data }) => hear?.(JSON.parse(data));
    // Why: browsers differ in when they try again by themselves, and one gives up.
    source.onerror = lost;
  }
  function lost(): void {
    if (nextTry === undefined && hear) {
      source?.close();
      ready = Promise.withResolvers();
      connected(false);
      nextTry = setTimeout(connect, nextTryMilliseconds);
    }
  }
  async function arrive(asked: Asked): Promise<Outcome> {
    for (;;) {
      await ready.promise;
      const outcome = await outcomeIfTaken(session, asked);
      if (outcome) {
        return outcome;
      }
      lost();
    }
  }
  function ask(asked: Asked): Promise<void> {
    const done = last.then(async () => {
      const error = errorIn(await arrive(asked));
      if (error) {
        throw error;
      }
    });
    last = done.catch(() => undefined);
    return done;
  }

  return {
    ...sessionByAsking(ask),
    open(listener, signal) {
      hear = listener;
      connect();
      const end = (): void => {
        hear = undefined;
        clearTimeout(nextTry);
        source?.close();
      };
      signal.addEventListener("abort", end, { once: true });
    },
  };
}

async function outcomeIfTaken(session: URL, asked: Asked): Promise<Outcome | undefined> {
  try {
    const response = await fetch(session, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(asked),
    });
    // Why: what the server refuses for good would be asked again and again, and hold up all that follows.
    if (response.status >= 400 && response.status < 500) {
      return { isDone: false };
    }
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

// Why: a tool that is active, and what is being written, belong to the tab and outlive a reload.
function tabNow(): string {
  const known = sessionStorage.getItem(nameOfTab);
  const tab = known ?? crypto.randomUUID();
  sessionStorage.setItem(nameOfTab, tab);
  return tab;
}

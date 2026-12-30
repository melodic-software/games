import { errorOf } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import { Refused } from "../../core/refused.ts";
import type {
  Asked,
  DocumentSession,
  Done,
  FilePiece,
  Outcome,
  UnstoredFile,
} from "../../core/wire.ts";
import { fromBase64, toBase64 } from "../base64.ts";
import type { Around } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";

const nextTryMilliseconds = 1000;
const nameOfTab = "screen-feedback tab";
// Why: in Base64 it is a third larger, and the server of a project takes 2 MB at once unless it says otherwise.
const pieceBytes = 1_000_000;

type AskedOverHttp = Asked | FilePiece;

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
  async function arrive(asked: AskedOverHttp): Promise<Outcome> {
    for (;;) {
      await ready.promise;
      const outcome = await outcomeIfTaken(session, asked);
      if (outcome) {
        return outcome;
      }
      lost();
    }
  }
  function ask(asked: AskedOverHttp): Promise<Done> {
    const done = last.then(async () => {
      const outcome = await arrive(asked);
      if (!outcome.isDone) {
        throw errorOf(outcome);
      }
      return outcome;
    });
    last = done.catch(() => undefined);
    return done;
  }
  async function keepInPieces(id: string, { name, content }: UnstoredFile): Promise<void> {
    const file = await content;
    const { size: bytes } = file;
    let from = 0;
    do {
      const piece = await toBase64(file.slice(from, from + pieceBytes));
      await ask({ type: "file-piece", id, name, from, bytes, content: piece });
      from += pieceBytes;
    } while (from < bytes);
  }

  return {
    ...sessionByAsking(ask),
    async keepFile(id, file) {
      try {
        await keepInPieces(id, file);
      } catch (error) {
        if (error instanceof Refused) {
          throw error;
        }
        // Why: a session that was started again meanwhile does not know the pieces before.
        await keepInPieces(id, file);
      }
    },
    async readFile(id) {
      const { content } = await ask({ type: "read-file", id });
      return content === undefined ? undefined : new Blob([fromBase64(content)]);
    },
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

async function outcomeIfTaken(session: URL, asked: AskedOverHttp): Promise<Outcome | undefined> {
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

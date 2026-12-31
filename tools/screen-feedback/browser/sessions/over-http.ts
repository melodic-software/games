import { errorOf } from "../../core/asked.ts";
import { Refused } from "../../core/refused.ts";
import type {
  Asked,
  DocumentSession,
  Done,
  FilePiece,
  Outcome,
  UnstoredFile,
} from "../../core/wire.ts";
import { nameOfLoaded } from "../../core/wire.ts";
import { fromBase64, toBase64 } from "../base64.ts";
import type { Around } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";
import { patienceFor } from "./patience.ts";

const nextTryMilliseconds = 1000;
const quietMilliseconds = 60_000;
const nameOfTab = "screen-feedback tab";
const pieceBytes = 1_000_000;

type AskedOverHttp = Asked | FilePiece;

export function sessionOverHttp(address: string, { connected }: Around): DocumentSession {
  const session = new URL(address);
  session.searchParams.set("tab", tabNow());
  let source: EventSource | undefined;
  let nextTry: ReturnType<typeof setTimeout> | undefined;
  let ready = Promise.withResolvers<void>();
  let last: Promise<unknown> = Promise.resolve();
  let isOpen = false;

  function connect(): void {
    nextTry = undefined;
    session.searchParams.set("page", location.href);
    source = new EventSource(session);
    source.onopen = () => {
      session.searchParams.delete(nameOfLoaded);
      connected(true);
      heard();
      ready.resolve();
    };
    source.onmessage = ({ data }) => tell(JSON.parse(data));
    source.onerror = disconnect;
  }
  function disconnect(): void {
    if (nextTry === undefined && isOpen) {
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
        heard();
        return outcome;
      }
      disconnect();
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
  const { calls, listen, tell, heard } = sessionByAsking(ask, quietMilliseconds);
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
    ...calls,
    async keepFile(id, file) {
      try {
        await keepInPieces(id, file);
      } catch (error) {
        if (error instanceof Refused) {
          throw error;
        }
        await keepInPieces(id, file);
      }
    },
    async readFile(id) {
      const { content } = await ask({ type: "read-file", id });
      return content === undefined ? undefined : new Blob([fromBase64(content)]);
    },
    open(hear, signal) {
      isOpen = true;
      session.searchParams.set(nameOfLoaded, "");
      listen(hear, signal);
      connect();
      const end = (): void => {
        isOpen = false;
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
      signal: AbortSignal.timeout(patienceFor(asked)),
    });
    if (response.status >= 400 && response.status < 500) {
      return { isDone: false };
    }
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

function tabNow(): string {
  const outermost = outermostWithin();
  const known: string | undefined = Reflect.get(outermost, nameOfTab);
  if (known !== undefined) {
    return known;
  }
  const { sessionStorage: kept } = outermost;
  const tab = kept.getItem(nameOfTab) ?? crypto.randomUUID();
  const forget = (): void => kept.removeItem(nameOfTab);
  forget();
  outermost.addEventListener("pageshow", forget);
  outermost.addEventListener("pagehide", () => kept.setItem(nameOfTab, tab));
  Reflect.set(outermost, nameOfTab, tab);
  return tab;
}

function outermostWithin(): Window {
  try {
    return top?.document ? top : window;
  } catch {
    return window;
  }
}

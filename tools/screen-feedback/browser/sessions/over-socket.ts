import { Refused } from "../../core/refused.ts";
import {
  type DocumentSession,
  nameOfInside,
  nameOfLoaded,
  type ToDocument,
  type UnstoredFile,
} from "../../core/wire.ts";
import { fromBase64, toBase64 } from "../base64.ts";
import type { Around } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";
import { openRequests } from "./requests.ts";

const firstPause = 1000;
const longestPause = 10_000;
const quietMilliseconds = 60_000;
const nameOfTab = "screen-feedback tab";
const pieceBytes = 1_000_000;

export function sessionOverSocket(
  url: string,
  { connected }: Pick<Around, "connected">,
): DocumentSession {
  const address = new URL(url);
  address.protocol = address.protocol.replace("http", "ws");
  address.searchParams.set("tab", tabNow());
  address.searchParams.set(window === top ? nameOfLoaded : nameOfInside, "");
  const requests = openRequests(breakOff);
  const { ask } = requests;
  const { calls, listen, tell, heard } = sessionByAsking(ask, quietMilliseconds);
  let socket: WebSocket | undefined;
  let nextTry: ReturnType<typeof setTimeout> | undefined;
  let pause = firstPause;

  function connect(): void {
    nextTry = undefined;
    address.searchParams.set("page", location.href);
    const next = new WebSocket(address);
    socket = next;
    next.onopen = () => {
      address.searchParams.delete(nameOfLoaded);
      connected("connected");
      heard();
      requests.sendBy((text) => next.send(text));
    };
    next.onmessage = ({ data }) => take(JSON.parse(data));
    next.onclose = breakOff;
  }
  function take(told: ToDocument): void {
    pause = firstPause;
    heard();
    if (told.type === "push") {
      tell(told.push);
    } else if (told.type === "outcome") {
      requests.settle(told.request, told.outcome);
    }
  }
  function letGo(): void {
    clearTimeout(nextTry);
    nextTry = undefined;
    requests.sendBy(undefined);
    if (socket) {
      Object.assign(socket, { onopen: null, onmessage: null, onclose: null });
      socket.close();
    }
  }
  function breakOff(): void {
    letGo();
    connected("reconnecting");
    nextTry = setTimeout(connect, pause);
    pause = Math.min(2 * pause, longestPause);
  }
  function tryNow(): void {
    if (nextTry !== undefined && document.visibilityState === "visible") {
      pause = firstPause;
      letGo();
      connect();
    }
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
      listen(hear, signal);
      connect();
      for (const [from, sign] of [
        [document, "visibilitychange"],
        [globalThis, "online"],
        [globalThis, "focus"],
      ] as const) {
        from.addEventListener(sign, tryNow, { signal });
      }
      signal.addEventListener("abort", letGo, { once: true });
    },
  };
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

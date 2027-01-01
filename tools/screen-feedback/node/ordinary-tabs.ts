import type { IncomingMessage } from "node:http";
import { type Duplex, PassThrough } from "node:stream";

import { type WebSocket, WebSocketServer } from "ws";

import { actForPage, type Found, outcomeOf } from "../core/asked.ts";
import type { PersonSession, WriteCalls } from "../core/contracts.ts";
import {
  type Asked,
  type FilePiece,
  nameOfInside,
  nameOfLoaded,
  type ToDocument,
} from "../core/wire.ts";

interface Given {
  readonly openTab: () => PersonSession;
  readonly changed: () => void;
}
type AskedOverSocket =
  Exclude<Asked, { readonly type: "keep-file" | "picture" | "zoom" }> | FilePiece;
interface ComingFile {
  readonly id: string;
  readonly content: PassThrough;
  readonly kept: Promise<void>;
  readonly bytes: number;
}
interface OpenPage {
  readonly url: string;
  readonly isOutermost: boolean;
}

export function ordinaryTabs({ openTab, changed }: Given) {
  const persons = new Map<string, PersonSession>();
  const pages = new Map<WebSocket, OpenPage>();
  const coming = new Map<Pick<WriteCalls, "keepFile">, ComingFile>();
  const sockets = new WebSocketServer({ noServer: true });

  function personIn(tab: string): PersonSession {
    const person = persons.get(tab) ?? openTab();
    persons.set(tab, person);
    return person;
  }
  function open(socket: WebSocket, { searchParams }: URL): void {
    const person = personIn(searchParams.get("tab") ?? "");
    const gone = new AbortController();
    const say = (told: ToDocument): void => socket.send(JSON.stringify(told));
    socket.on("message", (text) => void answer(person, String(text), say).catch(tellProblem));
    socket.on("error", tellProblem);
    socket.once("close", () => {
      gone.abort();
      pages.delete(socket);
      changed();
    });
    const url = searchParams.get("page") ?? "";
    pages.set(socket, { url, isOutermost: !searchParams.has(nameOfInside) });
    changed();
    if (searchParams.has(nameOfLoaded)) {
      person.loaded();
    }
    person.open((push) => say({ type: "push", push }), gone.signal);
  }
  async function answer(
    person: PersonSession,
    text: string,
    say: (told: ToDocument) => void,
  ): Promise<void> {
    const { request, ...asked } = JSON.parse(text) as AskedOverSocket & { request: string };
    const outcome = await outcomeOf(find(person, asked as AskedOverSocket), tellProblem);
    say({ type: "outcome", request, outcome });
  }
  const outermost = (): OpenPage[] => [...pages.values()].filter((page) => page.isOutermost);

  async function takePiece(person: Pick<WriteCalls, "keepFile">, piece: FilePiece): Promise<void> {
    const { id, name, from, bytes } = piece;
    if (from === 0) {
      await giveUp(person);
      const content = new PassThrough();
      const kept = person.keepFile({ id, name, content });
      kept.catch(() => content.destroy());
      coming.set(person, { id, content, kept, bytes: 0 });
    }
    const known = coming.get(person);
    if (known?.id !== id || known.bytes !== from) {
      throw new Error("A piece of a file is missing before this one.");
    }
    const { content, kept } = known;
    const next = Buffer.from(piece.content, "base64");
    await Promise.race([written(content, next), kept]);
    coming.set(person, { ...known, bytes: from + next.length });
    if (from + next.length >= bytes) {
      content.end();
      await kept;
      coming.delete(person);
    }
  }
  async function giveUp(person: Pick<WriteCalls, "keepFile">): Promise<void> {
    const { content, kept } = coming.get(person) ?? {};
    coming.delete(person);
    content?.destroy();
    await kept?.catch(() => undefined);
  }
  async function find(person: PersonSession, asked: AskedOverSocket): Promise<Found> {
    switch (asked.type) {
      case "file-piece":
        await takePiece(person, asked);
        return {};
      case "read-file": {
        const content = await person.readFile(asked.id);
        return content ? { content: Buffer.from(content).toString("base64") } : {};
      }
      default:
        return actForPage(person, asked);
    }
  }

  return {
    count: (): number => pages.size,
    url: (): string | undefined => outermost().at(-1)?.url,
    isAt: (url: string): boolean => outermost().some((page) => page.url === url),
    join(incoming: IncomingMessage, socket: Duplex, head: Buffer): void {
      const address = new URL(incoming.url ?? "", "http://session.invalid");
      sockets.handleUpgrade(incoming, socket, head, (page) => open(page, address));
    },
    close(): void {
      for (const socket of pages.keys()) {
        socket.terminate();
      }
    },
  };
}

const written = (content: PassThrough, piece: Buffer): Promise<void> =>
  new Promise((resolve) => void content.write(piece, () => resolve()));
const tellProblem = (error: unknown): void => void process.stderr.write(`${String(error)}\n`);

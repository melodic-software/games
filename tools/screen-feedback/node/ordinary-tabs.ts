import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { json } from "node:stream/consumers";

import { actForPage, type Found, outcomeOf } from "../core/asked.ts";
import type { HostCalls, PersonSession, WriteCalls } from "../core/contracts.ts";
import { type Asked, type FilePiece, nameOfLoaded } from "../core/wire.ts";

interface Given {
  readonly openTab: () => PersonSession;
  readonly changed: () => void;
}
type AskedOverHttp =
  Exclude<Asked, { readonly type: "keep-file" | "picture" | "zoom" }> | FilePiece;
interface ComingFile {
  readonly id: string;
  readonly pieces: readonly Buffer[];
}
export const pathOfTabs = "/person";

export function ordinaryTabs({ openTab, changed }: Given) {
  const persons = new Map<string, PersonSession>();
  const pages = new Map<ServerResponse, string>();
  const coming = new Map<Pick<WriteCalls, "keepFile">, ComingFile>();

  function personIn(tab: string): PersonSession {
    const person = persons.get(tab) ?? openTab();
    persons.set(tab, person);
    return person;
  }
  function tell(person: Pick<HostCalls, "open">, page: string, outgoing: ServerResponse): void {
    const gone = new AbortController();
    outgoing.once("close", () => {
      gone.abort();
      pages.delete(outgoing);
      changed();
    });
    pages.set(outgoing, page);
    changed();
    outgoing.writeHead(200, { "content-type": "text/event-stream" });
    person.open((push) => outgoing.write(`data: ${JSON.stringify(push)}\n\n`), gone.signal);
  }

  async function takePiece(person: Pick<WriteCalls, "keepFile">, piece: FilePiece): Promise<void> {
    const { id, name, from, bytes } = piece;
    const known = coming.get(person);
    const before = known?.id === id && from > 0 ? known.pieces : [];
    if (lengthOf(before) !== from) {
      throw new Error("A piece of a file is missing before this one.");
    }
    const pieces = [...before, Buffer.from(piece.content, "base64")];
    coming.set(person, { id, pieces });
    if (lengthOf(pieces) >= bytes) {
      await person.keepFile({ id, name, content: Readable.from(pieces) });
      coming.delete(person);
    }
  }
  async function find(person: PersonSession, asked: AskedOverHttp): Promise<Found> {
    switch (asked.type) {
      case "file-piece":
        await takePiece(person, asked);
        return {};
      case "read-file": {
        const content = await person.readFile(asked.id);
        return content ? { content: Buffer.from(content).toString("base64") } : {};
      }
      default:
        await actForPage(person, asked);
        return {};
    }
  }

  return {
    count: (): number => pages.size,
    address: (): string | undefined => [...pages.values()].at(-1),
    async serve(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
      const { searchParams } = new URL(incoming.url ?? "", "http://session.invalid");
      const person = personIn(searchParams.get("tab") ?? "");
      if (incoming.method === "GET") {
        if (searchParams.has(nameOfLoaded)) {
          person.loaded();
        }
        tell(person, searchParams.get("page") ?? "", outgoing);
        return;
      }
      const asked = (await json(incoming)) as AskedOverHttp;
      const outcome = await outcomeOf(find(person, asked), tellProblem);
      outgoing.end(JSON.stringify(outcome));
    },
    close(): void {
      for (const outgoing of pages.keys()) {
        outgoing.end();
      }
    },
  };
}

const lengthOf = (pieces: readonly Buffer[]): number =>
  pieces.reduce((sum, { length }) => sum + length, 0);
const tellProblem = (error: unknown): void => void process.stderr.write(`${String(error)}\n`);

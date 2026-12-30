import type { IncomingMessage, ServerResponse } from "node:http";
import { json } from "node:stream/consumers";

import { actForPage, outcomeOf } from "../core/asked.ts";
import type { PersonSession } from "../core/contracts.ts";
import type { Asked } from "../core/wire.ts";

interface Given {
  readonly openTab: () => PersonSession;
  readonly changed: () => void;
}
/** Where they ask, as opposed to an agent. */
export const pathOfTabs = "/person";

/** Tabs of a browser that nobody drives. A page is open as long as somebody hears what it is told. */
export function ordinaryTabs({ openTab, changed }: Given) {
  const persons = new Map<string, PersonSession>();
  const pages = new Map<ServerResponse, string>();

  function personIn(tab: string): PersonSession {
    const person = persons.get(tab) ?? openTab();
    persons.set(tab, person);
    return person;
  }
  function tell(person: PersonSession, page: string, outgoing: ServerResponse): void {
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

  return {
    count: (): number => pages.size,
    address: (): string | undefined => [...pages.values()].at(-1),
    async serve(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
      const { searchParams } = new URL(incoming.url ?? "", "http://session.invalid");
      const person = personIn(searchParams.get("tab") ?? "");
      if (incoming.method === "GET") {
        tell(person, searchParams.get("page") ?? "", outgoing);
        return;
      }
      const asked = (await json(incoming)) as Asked;
      const outcome = await outcomeOf(actForPage(person, asked), tellProblem);
      outgoing.end(JSON.stringify(outcome));
    },
    close(): void {
      for (const outgoing of pages.keys()) {
        outgoing.end();
      }
    },
  };
}

const tellProblem = (error: unknown): void => void process.stderr.write(`${String(error)}\n`);

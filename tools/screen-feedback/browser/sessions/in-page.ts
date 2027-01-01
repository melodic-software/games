import { type AskedOfPage, actForPage, type Found } from "../../core/asked.ts";
import type { PersonSession } from "../../core/contracts.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { sessionByAsking } from "./by-asking.ts";

export function sessionInPage(opened: Promise<PersonSession>): DocumentSession {
  const ask = async (asked: AskedOfPage): Promise<Found> => actForPage(await opened, asked);
  const { calls, listen, tell } = sessionByAsking(ask);
  return {
    ...calls,
    async keepFile(id, { name, content }) {
      const file = await content;
      const person = await opened;
      await person.keepFile({ id, name, content: allOf(file) });
    },
    async readFile(id) {
      const person = await opened;
      const content = await person.readFile(id);
      return content && new Blob([new Uint8Array(content)]);
    },
    open(hear, signal) {
      listen(hear, signal);
      void opened.then((person) => person.open(tell, signal));
    },
  };
}

async function* allOf(file: Blob): AsyncGenerator<Uint8Array> {
  yield new Uint8Array(await file.arrayBuffer());
}

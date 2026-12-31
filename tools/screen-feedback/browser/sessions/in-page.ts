import { type AskedOfPage, actForPage } from "../../core/asked.ts";
import type { PersonSession } from "../../core/contracts.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { sessionByAsking } from "./by-asking.ts";

export function sessionInPage(
  opened: Promise<PersonSession>,
  version: string | undefined,
): DocumentSession {
  function withVersion(item: Comment | Reply): Comment | Reply {
    if (item.motivation !== "commenting" || version === undefined) {
      return item;
    }
    const [first, ...others] = item.target;
    return {
      ...item,
      target: [versioned(first, version), ...others.map((one) => versioned(one, version))],
    };
  }
  async function ask(asked: AskedOfPage): Promise<void> {
    const person = await opened;
    await (asked.type === "keep"
      ? person.keep(withVersion(asked.item))
      : actForPage(person, asked));
  }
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

type Target = Comment["target"][number];
function versioned(target: Target, version: string): Target {
  const { state } = target;
  return typeof state === "object" && state["sf:snapshot"]
    ? { ...target, state: { ...state, "sf:snapshot": { version, ...state["sf:snapshot"] } } }
    : target;
}

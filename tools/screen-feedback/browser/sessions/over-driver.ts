import { newIdAlsoOnPlainHttp } from "../../core/annotation.ts";
import type { FromDocument, Names, ToDocument } from "../../core/wire.ts";
import type { Around, SessionOfPage } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";
import { openRequests } from "./requests.ts";

const quietMilliseconds = 1000;

interface Given extends Around {
  readonly version: number;
}

export function sessionOverDriver(
  { ask, hear: name }: Names,
  { version, isLate, connected, framed }: Given,
): SessionOfPage {
  const call = Reflect.get(globalThis, ask) as (text: string) => void;
  const leaving = new Map<string, Blob>();
  const requests = openRequests(() => connected("disconnected"));
  requests.sendBy(call);
  const { ask: request } = requests;
  const { calls, listen, tell, heard } = sessionByAsking(request, quietMilliseconds);

  function take(told: ToDocument): void {
    connected("connected");
    heard();
    switch (told.type) {
      case "push":
        tell(told.push);
        return;
      case "frame":
        framed(told.scope);
        return;
      case "outcome":
        requests.settle(told.request, told.outcome);
    }
  }
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value(text: string): number {
      take(JSON.parse(text));
      return version;
    },
  });

  return {
    ...calls,
    open(hear, signal) {
      listen(hear, signal);
      const use = ({ target }: Event): void => {
        if (target === globalThis) {
          calls.used();
        }
      };
      addEventListener("focus", use, { capture: true, signal });
      request({ type: "open", isLate }).catch(() => undefined);
    },
    tellBreadcrumb(breadcrumb) {
      const request = newIdAlsoOnPlainHttp();
      call(JSON.stringify({ type: "breadcrumb", breadcrumb, request } satisfies FromDocument));
    },
    tellTyped(words) {
      const request = newIdAlsoOnPlainHttp();
      call(JSON.stringify({ type: "typed", words, request } satisfies FromDocument));
    },
    async keepFile(id, { name, content }) {
      const file = await content;
      leaving.set(id, file.slice());
      try {
        const { size: bytes } = file;
        await request({ type: "keep-file", id, name, bytes });
      } finally {
        leaving.delete(id);
      }
    },
    contentOf: (id) => leaving.get(id),
    async readZoom() {
      const { content } = await request({ type: "zoom" });
      return content === undefined ? undefined : Number(content);
    },
    async readFile(id) {
      const { content } = await request({ type: "read-file", id });
      return content === undefined ? undefined : new Blob([Uint8Array.fromBase64(content)]);
    },
    async takePicture({ withMarks }) {
      const { content = "" } = await request({ type: "picture", withMarks });
      return new Blob([Uint8Array.fromBase64(content)], { type: "image/png" });
    },
  };
}

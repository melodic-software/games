import { type IncomingMessage, request } from "node:http";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";

import type { Answers } from "@melodic-software/local-web-server";

import { bundle, type Kind } from "./bundle.ts";
import { startProcess } from "./call-process.ts";
import { findStore, makeStore, type Store } from "./find-store.ts";
import { pathOfTabs } from "./ordinary-tabs.ts";

/**
 * Brings the tool to the pages of a server on this computer, in whichever browser the person uses. Give
 * them to forVite() or serveLocally(), and load /screen-feedback/tool.js with a script tag. The
 * session is that of the working copy, so an agent there hears what is said.
 */
export function screenFeedback(folder: string): Answers {
  const store = findStore(folder);
  const scripts = new Map<string, Promise<string>>();
  let starting: Promise<unknown> | undefined;

  async function reach(query: URLSearchParams, sent?: unknown): Promise<Response> {
    try {
      return await call(store, query, sent);
    } catch {
      makeStore(store, folder);
      starting ??= startProcess(store).finally(() => {
        starting = undefined;
      });
      await starting;
      return call(store, query, sent);
    }
  }
  async function scriptOf(entry: string, kind?: Kind): Promise<Response> {
    const script = scripts.get(entry) ?? bundle(entry, kind);
    scripts.set(entry, script);
    return new Response(await script, { headers: { "content-type": "text/javascript" } });
  }
  return {
    "GET /screen-feedback/tool.js": () => scriptOf("served.ts"),
    "GET /screen-feedback/screenshot.js": () =>
      scriptOf("picture/page-picture.ts", { isModule: true }),
    "GET /screen-feedback/session": ({ query }) => reach(query),
    "POST /screen-feedback/session": ({ query, sent }) => reach(query, sent),
  };
}

async function call({ socket }: Store, query: URLSearchParams, sent: unknown): Promise<Response> {
  const answered = Promise.withResolvers<IncomingMessage>();
  const outgoing = request(
    {
      socketPath: socket,
      path: `${pathOfTabs}?${query}`,
      method: sent === undefined ? "GET" : "POST",
    },
    answered.resolve,
  );
  outgoing.once("error", answered.reject);
  outgoing.end(sent === undefined ? undefined : JSON.stringify(sent));
  const incoming = await answered.promise;
  return new Response(Readable.toWeb(incoming) as ReadableStream & BodyInit, {
    headers: { "content-type": incoming.headers["content-type"] ?? "application/json" },
  });
}

import { once } from "node:events";
import { connect, type Socket } from "node:net";

import type { Answers } from "@melodic-software/local-web-server";

import { bundle, type Kind } from "./bundle.ts";
import { startProcess } from "./call-process.ts";
import { findStore, makeStore, type Store } from "./find-store.ts";

export const scriptOfTool = "/screen-feedback/tool.js";

/**
 * Brings the tool to the pages of a server on this computer, in whichever browser the person uses. Give
 * them to serveLocally(), and load /screen-feedback/tool.js with a script tag. For Vite there is
 * vite-plugin.ts. The session is that of the working copy, so an agent there hears what is said.
 * "opened" comes once, when the first page has joined the session: from then on it takes commands.
 */
export function screenFeedback(folder: string, opened?: () => void): Answers {
  const store = findStore(folder);
  const scripts = new Map<string, Promise<string>>();
  let starting: Promise<unknown> | undefined;
  let tellOpened = opened;

  async function reach(): Promise<Socket> {
    try {
      return await connectTo(store);
    } catch {
      makeStore(store, folder);
      starting ??= startProcess(store).finally(() => {
        starting = undefined;
      });
      await starting;
      return connectTo(store);
    }
  }
  async function scriptOf(entry: string, kind?: Kind): Promise<Response> {
    const script = scripts.get(entry) ?? bundle(entry, kind);
    scripts.set(entry, script);
    return new Response(await script, { headers: { "content-type": "text/javascript" } });
  }
  return {
    [`GET ${scriptOfTool}`]: () => scriptOf("served.ts"),
    "GET /screen-feedback/screenshot.js": () =>
      scriptOf("picture/page-picture.ts", { isModule: true }),
    async "WEBSOCKET /screen-feedback/session"() {
      const session = await reach();
      tellOpened?.();
      tellOpened = undefined;
      return session;
    },
  };
}

async function connectTo({ socket }: Store): Promise<Socket> {
  const connection = connect(socket);
  await once(connection, "connect");
  return connection;
}

import { once } from "node:events";
import { connect, type Socket } from "node:net";

import type { Answers } from "@melodic-software/local-web-server";

import { bundle, type Kind } from "./bundle.ts";
import { holdSession, startProcess } from "./call-process.ts";
import { findStore, makeStore, type Store } from "./find-store.ts";

export const scriptOfTool = "/screen-feedback/tool.js";

function partsFor(folder: string) {
  const store = findStore(folder);
  const scripts = new Map<string, Promise<string>>();
  let starting: Promise<unknown> | undefined;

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
  const tool = (): Promise<Response> => scriptOf("served.ts");
  const screenshot = (): Promise<Response> =>
    scriptOf("picture/page-picture.ts", { isModule: true });
  const answers: Answers = {
    [`GET ${scriptOfTool}`]: tool,
    "GET /screen-feedback/screenshot.js": screenshot,
    "WEBSOCKET /screen-feedback/session": reach,
  };
  return {
    answers,
    async preload(): Promise<Disposable> {
      await Promise.all([tool(), screenshot()]);
      (await reach()).destroy();
      return holdSession(store);
    },
  };
}

/**
 * Brings the tool to the pages of a server on this computer, in whichever browser the person uses. Give
 * them to serveLocally(), and load /screen-feedback/tool.js with a script tag. For Vite there is
 * vite-plugin.ts. The session is that of the working copy, so an agent there hears what is said.
 */
export const screenFeedback = (folder: string): Answers => partsFor(folder).answers;

/**
 * As screenFeedback(), but the tool is built and the session is open when this is done, and it stays
 * open until this is disposed. So a page works also when the files of the tool are changed, moved or
 * deleted meanwhile, and a request can be shown before the page is open.
 */
export async function preloadScreenFeedback(
  folder: string,
): Promise<Disposable & { readonly answers: Answers }> {
  const { answers, preload } = partsFor(folder);
  const held = await preload();
  return { answers, [Symbol.dispose]: () => held[Symbol.dispose]() };
}

async function connectTo({ socket }: Store): Promise<Socket> {
  const connection = connect(socket);
  await once(connection, "connect");
  return connection;
}

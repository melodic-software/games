import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { serveLocally } from "@melodic-software/local-web-server";

import { callProcess } from "../call-process.ts";
import { findStore } from "../find-store.ts";
import { screenFeedback } from "../http-handler.ts";
import type { Request, Response } from "../requests.ts";
import { pages } from "./pages.ts";

export interface ServedSite {
  /** It ends in a slash. */
  readonly address: string;
  /** What an agent in the same working copy is told. */
  ask(request: Request): Promise<Response["answer"]>;
}
const tag = '<script src="/screen-feedback/tool.js"></script>';

/** Invented pages of a dev server that brings the tool with it, in a working copy of its own. */
export async function serveWithTool(cleanUp: AsyncDisposableStack): Promise<ServedSite> {
  const folder = mkdtempSync(join(tmpdir(), "served-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, inside] of [
    ["XDG_STATE_HOME", "state"],
    ["XDG_CONFIG_HOME", "config"],
  ] as const) {
    const usual = process.env[name];
    process.env[name] = join(folder, inside);
    // Why: a browser that starts later would keep its own settings in a folder that is gone.
    cleanUp.defer(() => {
      if (usual === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = usual;
      }
    });
  }
  const store = findStore(folder);
  const showPage = ({ rest }: { readonly rest: string }): globalThis.Response | undefined => {
    const page = pages[`/${rest}`]?.replace("<title>", `${tag}<title>`);
    return page === undefined
      ? undefined
      : new Response(page, {
          headers: { "content-type": "text/html", "content-security-policy": "" },
        });
  };
  const answers = { ...screenFeedback(folder), "GET /": showPage };
  cleanUp.defer(async () => void (await callProcess(store, { word: "close" })));
  // Why: the server stops first, because a page that is still open would begin the session again.
  const { address } = cleanUp.use(await serveLocally({ port: 0, answers }));
  return {
    address,
    async ask(request) {
      const told = await callProcess(store, request);
      if (typeof told === "string" || told.exitCode !== 0) {
        throw new Error(JSON.stringify(told));
      }
      return told.answer;
    },
  };
}

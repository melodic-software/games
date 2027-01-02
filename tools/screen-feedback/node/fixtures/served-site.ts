import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { serveLocally } from "@melodic-software/local-web-server";

import { callProcess } from "../call-process.ts";
import { findStore } from "../find-store.ts";
import { screenFeedback } from "../http-handler.ts";
import type { Request } from "../requests.ts";
import type { Response } from "../responses.ts";
import { largePanel } from "./loop.ts";
import { type MorePages, pages } from "./pages.ts";

export interface ServedSite {
  readonly url: string;
  ask(request: Request): Promise<Response["answer"]>;
  tell(request: Request): Promise<Response>;
  signal(name: "SIGKILL" | "SIGSTOP" | "SIGCONT"): void;
  isAwayDuring(act: () => Promise<void>): Promise<void>;
}
const tag = '<script src="/screen-feedback/tool.js"></script>';

export async function serveWithTool(
  cleanUp: AsyncDisposableStack,
  more: MorePages = {},
): Promise<ServedSite> {
  const folder = mkdtempSync(join(tmpdir(), "served-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, inside] of [
    ["XDG_STATE_HOME", "state"],
    ["XDG_CONFIG_HOME", "config"],
  ] as const) {
    const usual = process.env[name];
    process.env[name] = join(folder, inside);
    cleanUp.defer(() => {
      if (usual === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = usual;
      }
    });
  }
  mkdirSync(join(folder, "config", "screen-feedback"), { recursive: true });
  writeFileSync(
    join(folder, "config", "screen-feedback", "settings.json"),
    JSON.stringify(largePanel),
  );
  const store = findStore(folder);
  const showPage = ({ rest }: { readonly rest: string }): globalThis.Response | undefined => {
    const page = (pages[`/${rest}`] ?? more[`/${rest}`])?.replace("<title>", `${tag}<title>`);
    return page === undefined
      ? undefined
      : new Response(page, {
          headers: {
            "content-type": "text/html",
            "content-security-policy": "",
            "x-frame-options": "SAMEORIGIN",
          },
        });
  };
  const answers = { ...screenFeedback(folder), "GET /": showPage };
  cleanUp.defer(async () => void (await callProcess(store, { word: "close" })));
  let server = await serveLocally({ port: 0, answers });
  cleanUp.defer(() => server[Symbol.asyncDispose]());
  const { address: url } = server;
  async function tell(request: Request): Promise<Response> {
    const told = await callProcess(store, request);
    if (typeof told === "string" || told.exitCode !== 0) {
      throw new Error(JSON.stringify(told));
    }
    return told;
  }
  return {
    url,
    tell,
    ask: async (request) => (await tell(request)).answer,
    signal(name) {
      const pid = execFileSync("pgrep", ["-f", `process.ts ${folder}`], { encoding: "utf8" });
      process.kill(Number(pid), name);
    },
    async isAwayDuring(act) {
      await server[Symbol.asyncDispose]();
      try {
        await act();
      } finally {
        server = await serveLocally({ port: Number(new URL(url).port), answers });
      }
    },
  };
}

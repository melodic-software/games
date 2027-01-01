import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { json } from "node:stream/consumers";
import test, { after, before, describe } from "node:test";

import { openToolbox } from "@melodic-software/command-runtime";

import { newFolder, serve, withNetwork } from "./fixtures/ask.ts";
import { putSmallPage } from "./fixtures/small-page.ts";
import { fileAt, pagesFrom } from "./index.ts";

const attack = readFileSync(join(import.meta.dirname, "fixtures/attack.html"), "utf8");
let repository = import.meta.dirname;
while (!existsSync(join(repository, "package-lock.json"))) {
  repository = dirname(repository);
}
const { call } = await openToolbox(repository);
const ownScripts = "default-src 'self' 'unsafe-inline' data:";

async function errorsInBrowser(url: string): Promise<string[] | undefined> {
  try {
    const answer = await call("capture", { url, folder: newFolder(), size: "640x480" });
    return Reflect.get(answer, "errors") as string[];
  } catch (error) {
    if ((error as { exitCode?: number }).exitCode === 3) {
      return undefined;
    }
    throw error;
  }
}

describe("in a real browser", withNetwork, () => {
  const did: unknown[] = [];
  const told: unknown[] = [];
  let ours = "";
  const others = createServer((request, response) => {
    if (request.method === "POST") {
      json(request).then(
        (sent) => told.push(sent),
        () => undefined,
      );
    }
    response.setHeader("content-type", "text/html");
    response.end(attack.replace("{target}", ours));
  });

  before(async () => {
    const dot = join(newFolder(), "dot.svg");
    const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9"/>
      <script>fetch("/act", { method: "POST", headers: { "content-type": "application/json" }, body: '"by a drawing"' })</script></svg>`;
    writeFileSync(dot, drawing);
    const { address } = await serve({
      "GET /": pagesFrom(putSmallPage(newFolder())),
      "GET /secret": () => ({ secret: "harbor" }),
      "GET /secret.css": () => new Response("b {}", { headers: { "content-type": "text/css" } }),
      "GET /shown/dot.svg": () => fileAt(dot),
      "POST /act": ({ sent }) => did.push(sent),
      "PUT /act": ({ sent }) => did.push(sent),
      "POST /kites": ({ sent }) => did.push(sent),
    });
    ours = address;
    others.listen(0, "127.0.0.1");
    await once(others, "listening");
  });
  after(() => others.close());

  test("Another page read or changed something here.", async (context) => {
    const { port } = others.address() as AddressInfo;
    for (const name of ["localhost", "127.0.0.1"]) {
      if (!(await errorsInBrowser(`http://${name}:${port}/`))) {
        context.skip("There is no browser here");
        return;
      }
    }
    assert.deepEqual(told, [[], []], "both pages tried everything and got nothing");
    assert.deepEqual(did, []);
  });

  test("Two local pages shared their cookies, because a port does not part them.", {
    timeout: 60_000,
  }, async (context) => {
    async function cookieAtSecond(own: { name?: string }, other: { name?: string }) {
      const seen = Promise.withResolvers<unknown>();
      const page = (script: string) => () =>
        new Response(`<!doctype html><link rel="icon" href="data:,"><script>${script}</script>`, {
          headers: { "content-type": "text/html", "content-security-policy": ownScripts },
        });
      const second = await serve(
        {
          "GET /": page(
            "fetch('/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify([isSecureContext, document.cookie]) })",
          ),
          "POST /seen": ({ sent }) => {
            seen.resolve(sent);
            return {};
          },
        },
        other,
      );
      const first = await serve(
        { "GET /": page(`document.cookie = "by=first"; location.href = "${second.address}"`) },
        own,
      );
      const errors = await errorsInBrowser(first.address);
      if (!errors) {
        return undefined;
      }
      assert.deepEqual(errors, []);
      return seen.promise;
    }
    const withoutNames = await cookieAtSecond({}, {});
    if (!withoutNames) {
      context.skip("There is no browser here");
      return;
    }
    assert.deepEqual(withoutNames, [true, "by=first"]);
    assert.deepEqual(await cookieAtSecond({ name: "kites" }, { name: "lamps" }), [true, ""]);
  });

  test("our own page finds its package, and may send", async (context) => {
    const errors = await errorsInBrowser(ours);
    if (!errors) {
      context.skip("There is no browser here");
      return;
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(did, [{ kites: 4, isLoadedOnce: true }]);
  });
});

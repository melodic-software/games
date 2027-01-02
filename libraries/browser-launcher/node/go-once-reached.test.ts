import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import test from "node:test";

import type { Page } from "playwright-core";

import { answers, goOnceReached } from "./go-once-reached.ts";

const patience = AbortSignal.timeout(10_000);

function browserThatSays(...failures: readonly string[]) {
  const left = [...failures];
  const page = {
    goto: async () => {
      const failure = left.shift();
      if (failure) {
        throw new Error(failure);
      }
    },
  };
  return { page: page as unknown as Page, left };
}

test("a page that is served here opens although Windows refuses it at first", async (t) => {
  const { createServer: serve } = await import("node:http");
  const server = serve((_request, response) => response.end()).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { page, left } = browserThatSays(
    "net::ERR_CONNECTION_REFUSED",
    "Navigation is interrupted by another navigation",
  );
  await goOnceReached(page, address, { patience });
  assert.deepEqual(left, []);
});

test("a page that nobody serves is refused at once", async () => {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  const { page, left } = browserThatSays("net::ERR_CONNECTION_REFUSED", "never said");
  await assert.rejects(goOnceReached(page, `http://127.0.0.1:${port}`, { patience }), /REFUSED/);
  assert.deepEqual(left, ["never said"]);
});

test("A page with a name of its own was waited for until the patience ended.", async ({ mock }) => {
  const { createServer: serve } = await import("node:http");
  await using server = serve((_, response) => response.end("ours"));
  await once(server.listen(0, "127.0.0.1"), "listening");
  const { port } = server.address() as AddressInfo;
  const realFetch = globalThis.fetch;
  const ownPatience = AbortSignal.timeout(5000);
  mock.method(globalThis, "fetch", async (place: string, options: RequestInit) => {
    if (place.includes("kites")) {
      await once(options.signal as AbortSignal, "abort");
      throw new Error("No answer about this name");
    }
    return realFetch(place, options);
  });
  assert.ok(await answers(`http://kites.localhost:${port}/`, ownPatience));
  assert.equal(ownPatience.aborted, false);
});

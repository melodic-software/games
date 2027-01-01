import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { ask, serve, withNetwork } from "./fixtures/ask.ts";

describe("a page that somebody else wrote", withNetwork, async () => {
  const { address } = await serve(
    { "GET /pages/": () => new Response("harbor"), "GET /open": () => "harbor" },
    { onlyInFrames: ["/pages/1"], openToAll: ["/open"] },
  );
  const inFrame = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" };

  test("a frame gets it with its rules, also under our other name or when it loads itself again", async () => {
    const { port } = new URL(address);
    for (const from of ["same-origin", "cross-site"]) {
      const headers = { ...inFrame, "sec-fetch-site": from, host: `localhost:${port}` };
      const { status, headers: got } = await ask(address, "/pages/1", { headers });
      assert.equal(status, 200);
      assert.equal(got["connection-allowlist"], `("http://localhost:${port}/pages/1")`);
      const rules = String(got["content-security-policy"]).split("; ");
      for (const rule of ["default-src 'none'", "sandbox allow-scripts"]) {
        assert.ok(rules.includes(rule), rule);
      }
      assert.match(
        rules.join("; "),
        new RegExp(`frame-ancestors http://localhost:${port} http://127`),
      );
    }
  });

  test("In a window of its own it could go anywhere.", async () => {
    const inWindow = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
    for (const headers of [{}, inWindow, { "sec-fetch-site": "same-origin" }]) {
      const { status, text } = await ask(address, "/pages/1", { headers });
      assert.deepEqual(
        [status, text],
        [403, "This is only shown inside the page that it belongs to."],
      );
    }
  });

  test("it gets nothing else from here, and no other address may be framed", async () => {
    const asPage = { origin: "null", "sec-fetch-site": "cross-site" };
    assert.equal((await ask(address, "/open", { headers: asPage })).status, 403);
    const headers = { ...inFrame, "sec-fetch-site": "cross-site" };
    assert.equal((await ask(address, "/pages/2", { headers })).status, 403);
  });
});

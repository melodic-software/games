import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import test, { describe } from "node:test";

import { ask, serve, withNetwork } from "./fixtures/ask.ts";
import { serveLocally } from "./serve-locally.ts";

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
    }
  });

  test("It was framed under the name of the page around it, where it can stop that page.", async () => {
    const { port } = new URL(address);
    for (const [own, other] of [
      ["localhost", "127.0.0.1"],
      ["127.0.0.1", "localhost"],
    ]) {
      const headers = { ...inFrame, "sec-fetch-site": "cross-site", host: `${own}:${port}` };
      const { headers: got } = await ask(address, "/pages/1", { headers });
      const rules = String(got["content-security-policy"]).split("; ");
      assert.ok(rules.includes(`frame-ancestors http://${other}:${port}`), rules.join("; "));
    }
  });

  test("Another program at [::1] answered for a page, because a browser looks for localhost there first.", async (t) => {
    const { port } = new URL(address);
    const headers = { ...inFrame, "sec-fetch-site": "cross-site", host: `localhost:${port}` };
    assert.equal((await ask(`http://[::1]:${port}/`, "/pages/1", { headers })).text, "harbor");

    const other = createServer().listen(0, "::1");
    await once(other, "listening");
    t.after(() => other.close());
    const taken = (other.address() as { port: number }).port;
    const given = { port: taken, answers: {} };
    await assert.rejects(serveLocally({ ...given, onlyInFrames: ["/pages/1"] }), {
      message: `Something runs at port ${taken} already. Open it, or choose another port.`,
    });
    await using free = await serveLocally(given);
    assert.equal(free.address, `http://127.0.0.1:${taken}/`, "the refusal holds no port");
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

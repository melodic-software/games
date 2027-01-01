import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

import { ask, newFolder, serve, withNetwork } from "./fixtures/ask.ts";
import { fileAt, shutInPage } from "./index.ts";

const page = join(newFolder(), "a <b> & c.html");
writeFileSync(page, "<h1>Harbor</h1>");
const inFrame = { "sec-fetch-site": "same-origin", "sec-fetch-dest": "iframe" };
const inWindow = {
  "sec-fetch-site": "none",
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
};

describe("a page that somebody else wrote", withNetwork, async () => {
  const { address } = await serve(
    {
      "GET /pages/": () => shutInPage(page),
      "GET /text": () => fileAt(page),
      "GET /gone": () => shutInPage(undefined),
      "GET /open": () => "harbor",
    },
    { openToAll: ["/open"] },
  );
  const rulesOf = async (path: string, headers: Record<string, string>) => {
    const told = await ask(address, path, { headers });
    return { ...told, rules: String(told.headers["content-security-policy"]).split("; ") };
  };

  test("it runs in a frame of ours, and may reach nothing", async () => {
    for (const headers of [inFrame, {}]) {
      const { status, text, rules, headers: got } = await rulesOf("/pages/1", headers);
      assert.deepEqual([status, text], [200, "<h1>Harbor</h1>"]);
      assert.equal(got["content-type"], "text/html; charset=utf-8");
      assert.equal(got["x-frame-options"], "SAMEORIGIN");
      assert.deepEqual(rules, [
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        "img-src data: blob:",
        "font-src data: blob:",
        "media-src data: blob:",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'self'",
        "sandbox allow-scripts",
      ]);
    }
  });

  test("In a window of its own it could move that window elsewhere.", async () => {
    const { text, rules } = await rulesOf("/pages/1;script-src%20*?framed", inWindow);
    assert.doesNotMatch(text, /Harbor/);
    assert.match(text, /<title>a &lt;b&gt; &amp; c\.html<\/title>/);
    assert.match(
      text,
      /<iframe sandbox="allow-scripts" src="\/pages\/1%3Bscript-src%20\*\?framed">/,
    );
    assert.ok(rules.includes("default-src 'none'"));
    assert.ok(rules.includes(`frame-src ${address}pages/1%3Bscript-src%20*`), rules.join("; "));
  });

  test("it gets nothing else from here, not even what is open to all", async () => {
    const asPage = { origin: "null", "sec-fetch-site": "cross-site" };
    assert.equal((await ask(address, "/open", { headers: asPage })).status, 403);
    const fromElsewhere = { headers: { ...inFrame, "sec-fetch-site": "cross-site" } };
    assert.equal((await ask(address, "/pages/2", fromElsewhere)).status, 403);
    assert.equal((await ask(address, "/gone")).status, 404);
    const { headers } = await ask(address, "/text");
    assert.match(String(headers["content-type"]), /^text\/plain/);
  });
});

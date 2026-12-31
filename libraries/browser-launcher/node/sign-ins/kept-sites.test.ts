import assert from "node:assert/strict";
import { hostname } from "node:os";
import test from "node:test";

import { isThisComputer, siteAt } from "./kept-sites.ts";

test("a site is a page of the web that is not on this computer", () => {
  assert.equal(siteAt("https://a.test:8443/path?q"), "https://a.test:8443");
  for (const address of [
    "",
    ":",
    "about:blank",
    "file:///tmp/a.html",
    "http://localhost:4000/",
    "https://[::1]:3/",
    "http://127.8.0.1",
    "http://app.localhost",
    "http://localhost.:3000",
    "http://[::ffff:127.0.0.1]:3000",
    `http://${hostname()}:3000`,
  ]) {
    assert.equal(siteAt(address), undefined, address);
  }
  assert.ok(isThisComputer(".app.localhost"));
  assert.ok(!isThisComputer("localhost.test"));
});

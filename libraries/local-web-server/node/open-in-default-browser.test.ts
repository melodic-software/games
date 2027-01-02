import assert from "node:assert/strict";
import test from "node:test";

import { openInDefaultBrowser } from "./open-in-default-browser.ts";

test("only an address that a local server made is opened", () => {
  for (const address of ["http://127.0.0.1:4640/", "http://rank-pictures.localhost:4640/"]) {
    openInDefaultBrowser({ address }, assert.fail, false)[Symbol.dispose]();
  }
  for (const address of [
    "https://127.0.0.1:4640/",
    "http://example.com:80/",
    "http://127.0.0.1.example.com:80/",
    "http://kites.localhost.example.com:80/",
    "http://kites@example.com:80/",
    "http://-kites.localhost:80/",
    "http://127.0.0.1:4640/?a=1&b=2",
    "file:///etc/passwd",
    "--help",
  ]) {
    assert.throws(
      () => openInDefaultBrowser({ address }, () => undefined, true),
      /local server/,
      address,
    );
  }
});

import assert from "node:assert/strict";
import test from "node:test";

import { openInDefaultBrowser } from "./open-in-default-browser.ts";

test("only an address that a local server made is opened", async () => {
  for (const address of ["http://127.0.0.1:4640/", "http://rank-pictures.localhost:4640/"]) {
    await openInDefaultBrowser({ address }, assert.fail);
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
    await assert.rejects(
      openInDefaultBrowser({ address }, () => undefined),
      /local server/,
      address,
    );
  }
});

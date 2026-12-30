import assert from "node:assert/strict";
import { test } from "node:test";

import { pageAt, withoutSecrets } from "./address.ts";

test("an address keeps what names the page, and loses what opens it", () => {
  const cases = {
    "http://anna:pw@localhost:5173/a?tab=2": "http://localhost:5173/a?tab=2",
    "http://localhost/a?access_token=abc&tab=2": "http://localhost/a?access_token=hidden&tab=2",
    "http://localhost/a?code=1&barcode=2": "http://localhost/a?code=hidden&barcode=2",
    "http://localhost/#id_token=abc&view=list": "http://localhost/#id_token=hidden&view=list",
    "about:srcdoc": "about:srcdoc",
  };
  for (const [address, shown] of Object.entries(cases)) {
    assert.equal(withoutSecrets(address), shown);
  }
});

test("a place on a page is no page of its own, unless the application made it one", () => {
  assert.equal(pageAt("http://localhost/a?tab=2#prices"), "http://localhost/a?tab=2");
  assert.equal(pageAt("http://localhost/#/bays"), "http://localhost/#/bays");
  assert.equal(pageAt("about:srcdoc"), "about:srcdoc");
});

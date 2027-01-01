import assert from "node:assert/strict";
import { test } from "node:test";

import { pageAt, withoutSecrets, withoutValues } from "./url.ts";

test("a URL keeps what names the page, and loses what opens it", () => {
  const cases = {
    "http://anna:pw@localhost:5173/a?tab=2": "http://localhost:5173/a?tab=2",
    "http://localhost/a?access_token=abc&tab=2": "http://localhost/a?access_token=hidden&tab=2",
    "http://localhost/a?code=1&barcode=2": "http://localhost/a?code=hidden&barcode=2",
    "http://localhost/#id_token=abc&view=list": "http://localhost/#id_token=hidden&view=list",
    "http://localhost/a?jwt=abc&SAMLResponse=abc&accessKey=abc&otp=1&sid=1":
      "http://localhost/a?jwt=hidden&SAMLResponse=hidden&accessKey=hidden&otp=hidden&sid=hidden",
    "http://localhost/a?ticket=ST-1-abc&state=eyJhbGci.eyJzdWIi.c2ln":
      "http://localhost/a?ticket=hidden&state=hidden",
    "http://localhost/a?ticket=42&side=left": "http://localhost/a?ticket=42&side=left",
    "http://localhost/a?next=/cb?token=abc&tab=2":
      "http://localhost/a?next=%2Fcb%3Ftoken%3Dhidden&tab=2",
    "http://localhost/a?next=%2Fcb%3Ftoken%3Dabc": "http://localhost/a?next=%2Fcb%3Ftoken%3Dhidden",
    "http://localhost/a?next=%2Fcb%3Fn%3D1&off=5%": "http://localhost/a?next=%2Fcb%3Fn%3D1&off=5%",
    "about:srcdoc": "about:srcdoc",
  };
  for (const [url, shown] of Object.entries(cases)) {
    assert.equal(withoutSecrets(url), shown);
  }
});

test("the values of a URL can all be hidden, and the names stay", () => {
  const cases = {
    "http://localhost/find/a?q=marzipan&tab=2": "http://localhost/find/a?q=hidden&tab=hidden",
    "http://localhost/?marzipan&q=a=b": "http://localhost/?hidden&q=hidden",
    "http://localhost/#/find/marzipan?q=a": "http://localhost/#hidden?q=hidden",
    "http://localhost/#q=a%26b&tab=": "http://localhost/#q=hidden&tab=hidden",
    "http://localhost/find": "http://localhost/find",
    "about:srcdoc": "about:srcdoc",
  };
  for (const [url, shown] of Object.entries(cases)) {
    assert.equal(withoutValues(url), shown);
  }
});

test("a place on a page is no page of its own, unless the application made it one", () => {
  assert.equal(pageAt("http://localhost/a?tab=2#prices"), "http://localhost/a?tab=2");
  assert.equal(pageAt("http://localhost/#/bays"), "http://localhost/#/bays");
  assert.equal(pageAt("about:srcdoc"), "about:srcdoc");
});

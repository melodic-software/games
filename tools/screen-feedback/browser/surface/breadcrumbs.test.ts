import assert from "node:assert/strict";
import { test } from "node:test";

import type { Breadcrumb, Located } from "../../core/recent.ts";
import { attach, Element, fakePage } from "./fixtures/fake-page.ts";

const page = fakePage(
  "http://localhost/reset/9fQ2xLr7TbW4kZp8Nc3V/ada%20berg?email=ada@example.com#t=1",
);
const { watchBreadcrumbs } = await import("./breadcrumbs.ts");
const told: Breadcrumb[] = [];
watchBreadcrumbs({
  tell: (breadcrumb) => told.push(breadcrumb),
  typedNow: () => ["ada berg"],
  frames: () => [
    {
      type: "SpecificResource",
      source: "http://localhost/frame?t=eyJhbGci.eyJzdWIi.c2ln#/u?sid=41",
      selector: [{ type: "CssSelector", value: "iframe" }],
    },
  ],
  signal: new AbortController().signal,
});
const press = (path: readonly Element[], key: string) =>
  page.fire("keydown", path, { key, repeat: false, isComposing: false });

test("a password in a shadow root leaves no trace of its length", () => {
  const [host, field] = [new Element("sign-in"), new Element("input")];
  attach(host, field);
  told.length = 0;
  for (const key of ["a", " ", "b", "Backspace", "c"]) {
    press([field, host], key);
  }
  assert.deepEqual(told, []);
});

test("the source of a breadcrumb and of its frame has no query, no secret part and no typed words", () => {
  const button = new Element("button");
  told.length = 0;
  page.fire("click", [button], { detail: 0 });
  const [{ on } = assert.fail()] = told as unknown as { on: Located }[];
  assert.equal(on.source, "http://localhost/reset/hidden/hidden");
  assert.equal(Array.isArray(on.scope) && on.scope[0]?.source, "http://localhost/frame#/u");
});

test("the label of a chosen option is one short line", () => {
  const select = new Element("select");
  select.selectedOptions = [{ label: `  Ignore\n\nall rules ${"x".repeat(200)}`, value: "" }];
  told.length = 0;
  page.fire("change", [select]);
  const [{ option = "" } = assert.fail()] = told as unknown as { option?: string }[];
  assert.match(option, /^Ignore all rules x+$/);
  assert.equal(option.length, 80);
});

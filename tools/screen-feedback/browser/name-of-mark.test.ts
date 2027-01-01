import assert from "node:assert/strict";
import { test } from "node:test";

import { nameOfThing } from "./name-of-mark.ts";

test("a thing without words has the last step of its path as its name", () => {
  const nameAt = (value: string): string =>
    nameOfThing({ selector: [{ type: "CssSelector", value }] });
  assert.equal(nameAt("#list > li:nth-of-type(2)"), "li");
  assert.equal(nameAt('main > [data-testid="Save\\ file"]'), '[data-testid="Save\\ file"]');
});

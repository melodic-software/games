import assert from "node:assert/strict";
import test from "node:test";

import { withoutSent } from "./text-area.ts";

test("What was written while a letter was sent went away with it.", () => {
  assert.equal(withoutSent("Hello", "Hello"), "");
  assert.equal(withoutSent("  Hello\nand more", "Hello"), "and more");
  assert.equal(withoutSent("Something else", "Hello"), "Something else");
});

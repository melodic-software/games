import assert from "node:assert/strict";
import test from "node:test";

import { writtenSize } from "./written-size.ts";

test("A file was larger than a limit of 0 MB.", () => {
  const sizes = [512, 300_000, 1024 * 1024, 1.5 * 1024 * 1024, 25 * 1024 * 1024];
  assert.deepEqual(sizes.map(writtenSize), ["0.5 KB", "292.9 KB", "1 MB", "1.5 MB", "25 MB"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { whyNotOpen } from "./explain.ts";

test("why a page is not open names every URL without what opens it", () => {
  const [url, next] = ["http://localhost/a?code=1", "http://localhost/b?tab=2&token=abc"];
  const message = `Navigation to "${url}" is interrupted by another navigation to "${next}"`;
  const { answer } = whyNotOpen(new Error(message), { word: "open", url });
  assert.equal(
    answer.refused,
    'The page is not open: Navigation to "http://localhost/a?code=hidden" is interrupted by another navigation to "http://localhost/b?tab=2&token=hidden"',
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { previewOf } from "./preview-of-file.ts";

test("what a file is shows in its type, or else in its name", () => {
  for (const [type, name, preview] of [
    ["image/png", "page.png", "picture"],
    ["video/webm", "click.webm", "video"],
    ["audio/wav", "sound.wav", "video"],
    ["text/csv", "measures", "text"],
    ["application/json", "data", "text"],
    ["application/ld+json", "data", "text"],
    ["", "NOTES.MD", "text"],
    ["application/octet-stream", "run.log", "text"],
    ["application/pdf", "plan.pdf", "none"],
    ["", "text", "none"],
  ] as const) {
    assert.equal(previewOf({ name, type }), preview, `${name} ${type}`);
  }
});

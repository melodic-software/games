import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("a page gets the types of what it hands over, without any code of the tool or of a panel", async () => {
  const entry = import.meta.resolve("@melodic-software/screen-feedback/adapter.ts");
  assert.deepEqual(Object.keys(await import(entry)), []);
  const text = readFileSync(new URL(entry), "utf8");
  assert.deepEqual(
    [...text.matchAll(/^(.*)\bfrom "(.+)";$/gm)].map(([, what, from]) => [
      what?.split(" ", 2).join(" "),
      from,
    ]),
    [
      ["import type", "@melodic-software/tuning-values/value.ts"],
      ["import type", "../core/shapes.ts"],
    ],
  );
});

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { licensesOfLetters } from "./css-bundle.ts";

test("every font brings its license along", () => {
  const fonts = new URL("../browser/theme/fonts/", import.meta.url);
  const there = readdirSync(fonts).filter((name) => name.endsWith("-LICENSE.txt"));
  const fontsHere = readdirSync(fonts).filter((name) => name.endsWith(".woff2"));
  const named = licensesOfLetters.map((file) => fileURLToPath(file).split("/").at(-1));
  assert.deepEqual(named.toSorted(), there.toSorted());
  for (const font of fontsHere) {
    assert.ok(
      there.some((license) => font.startsWith(license.replace("-LICENSE.txt", ""))),
      `${font} has no license`,
    );
  }
});

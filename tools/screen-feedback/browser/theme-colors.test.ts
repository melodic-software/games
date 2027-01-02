import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import colors from "@melodic-software/design-system/colors.json" with { type: "json" };

const here = import.meta.dirname;

test("A style gave the name of a color to a length, and a field on a phone lost its edge.", () => {
  const sheets = globSync("**/*.css", { cwd: here });
  assert.ok(sheets.length > 10);
  const found = sheets.flatMap((path) =>
    [...readFileSync(join(here, path), "utf8").matchAll(/^\s*--([\w-]+):/gm)].flatMap(
      ([, name = ""]) => (Object.hasOwn(colors, name) ? [`${path}: --${name}`] : []),
    ),
  );
  assert.deepEqual(found, []);
});

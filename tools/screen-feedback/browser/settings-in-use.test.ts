import assert from "node:assert/strict";
import { test } from "node:test";

import { allRules } from "../core/settings.ts";
import { settingsInUse } from "./settings-in-use.ts";
import { slicesWithAgent } from "./slices.ts";

test("with all parts and all details, each setting has an effect", () => {
  const inUse = new Set(settingsInUse(slicesWithAgent));
  assert.deepEqual(inUse, new Set(allRules.map(([name]) => name)));
});

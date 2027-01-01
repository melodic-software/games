import assert from "node:assert/strict";
import { test } from "node:test";

import { isControl } from "../core/controls.ts";
import { allRules } from "../core/settings.ts";
import { settingsInUse } from "./settings-in-use.ts";
import { slicesWithAgent } from "./slices.ts";
import { toolsIn } from "./tools-in.ts";

test("with all parts and all details, each setting has an effect", () => {
  const inUse = new Set(settingsInUse(slicesWithAgent));
  assert.deepEqual(inUse, new Set(allRules.map(([name]) => name)));
});

test("the settings call each tool by its own name", () => {
  const titles = new Map<string, string>(allRules.map(([name, { title }]) => [name, title]));
  const tools = toolsIn(slicesWithAgent).filter(({ name }) => isControl(name));
  assert.equal(tools.length, 5);
  assert.deepEqual(
    tools.map(({ name }) => titles.get(`controls.${name}`)),
    tools.map(({ title }) => title),
  );
});

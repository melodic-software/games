import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { house } from "../repository.ts";
import capability from "../schemas/module.schema.json" with { type: "json" };

const program = JSON.parse(
  readFileSync(join(house, "libraries/command-runtime/schemas/program.schema.json"), "utf8"),
) as { readonly properties: Record<string, unknown> };

// Why: the runtime must validate programs without depending on repository checks.
test("a program is described the same way to the toolbox and to the checks", () => {
  const { summary, start } = capability.properties;
  assert.deepEqual(program.properties, { summary, start });
});

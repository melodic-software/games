import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

import { Ajv2020 } from "ajv/dist/2020.js";

import program from "../schemas/examples/program.example.json" with { type: "json" };
import schema from "../schemas/program.schema.json" with { type: "json" };
import { openFormats } from "./schema-validation.ts";

test("the toolbox opens its own formats outside a repository", async () => {
  const formats = await openFormats(join(import.meta.dirname, ".."), { checksEach: true });
  assert.deepEqual(formats.problems, []);
  for (const name of ["settings", "tool-event"]) {
    const example = join(import.meta.dirname, `../schemas/examples/${name}.example.json`);
    assert.equal(formats.open(example, `${name}/1`).format, name);
  }
});

test("the example program fits its contract", () => {
  assert.ok(new Ajv2020().validate(schema, program));
});

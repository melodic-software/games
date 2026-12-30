import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import { openFormats } from "@melodic-software/command-runtime";

import sceneObjects from "../schemas/examples/scene-objects.example.json" with { type: "json" };
import values from "../schemas/examples/values.example.json" with { type: "json" };

const scratch = mkdtempSync(join(tmpdir(), "file-formats-"));
after(() => rmSync(scratch, { recursive: true }));
mkdirSync(join(scratch, "libraries"));
symlinkSync(dirname(import.meta.dirname), join(scratch, "libraries/tuning-values"), "junction");
const formats = await openFormats(scratch, { checksEach: true });

function open(document: object, format: string): unknown {
  const file = join(scratch, "document.json");
  writeFileSync(file, JSON.stringify(document));
  return formats.open(file, format);
}

test("an id of digits only is refused in both formats, because it would lose its place", () => {
  const { billow } = values.values;
  const shapedBy = (id: string) => ({
    ...sceneObjects,
    things: { moth: { name: "Moth kite", values: [id] } },
  });
  assert.deepEqual(formats.problems, []);
  open({ ...values, values: { "wind-2": billow } }, "values/1");
  open(shapedBy("1.5"), "scene-objects/1");
  assert.throws(() => open({ ...values, values: { 2: billow } }, "values/1"), /must match pattern/);
  assert.throws(() => open(shapedBy("1"), "scene-objects/1"), /must match pattern/);
});

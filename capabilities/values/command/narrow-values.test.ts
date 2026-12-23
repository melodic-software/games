import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import { openToolbox } from "@melodic-software/toolbox-command/tools.ts";

import type { Things } from "./generated/things.ts";
import type { Values } from "./generated/values.ts";
import { run } from "./narrow-values.ts";

const example = (name: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../contract/", `${name}.example.json`), "utf8"),
  );
const values: Values = example("values");
const colors: Values = example("values.color");
const things: Things = example("things");

const scratch = mkdtempSync(join(tmpdir(), "narrow-values-test-"));
after(() => rmSync(scratch, { recursive: true }));

/** Asks through the toolbox, which also checks both files against their formats. */
async function askToolbox({ ids, shapedBy }: { ids: string[]; shapedBy: string[] }) {
  const root = mkdtempSync(join(scratch, "repository-"));
  mkdirSync(join(root, "capabilities"));
  symlinkSync(dirname(import.meta.dirname), join(root, "capabilities/values"), "junction");
  const { billow } = values.values;
  const file = (name: string, document: object): string => {
    writeFileSync(join(root, name), JSON.stringify(document));
    return join(root, name);
  };
  const { call } = await openToolbox(root);
  return (await call("narrow-values", {
    values: file("values.json", {
      ...values,
      values: Object.fromEntries(ids.map((id) => [id, billow])),
    }),
    things: file("things.json", {
      ...things,
      things: { moth: { name: "Moth kite", values: shapedBy } },
    }),
    thing: "moth",
  })) as Values;
}

test("keeps the values of one thing, the strongest first", () => {
  const { billow, windSpeed } = values.values;
  const narrowed = run({ values, things, thing: "moth" });
  assert.deepEqual(Object.entries(narrowed.values), [
    ["billow", billow],
    ["windSpeed", windSpeed],
  ]);
  assert.equal(narrowed.subject, values.subject);
});

test("keeps nothing for a thing that no value shapes", () => {
  assert.deepEqual(run({ values, things, thing: "sun" }).values, {});
});

test("keeps a color as it is now, and the one it started with", () => {
  const painted: Things = { ...things, things: { moth: { name: "Moth kite", values: ["sail"] } } };
  assert.deepEqual(run({ values: colors, things: painted, thing: "moth" }), colors);
});

test("a thing that does not exist is refused with the names of those that do", () => {
  assert.throws(() => run({ values, things, thing: "mouth" }), /mouth.*Known: moth, sun/);
});

test("a thing that names a value that does not exist is refused", () => {
  assert.throws(() => run({ values: colors, things, thing: "moth" }), /moth is shaped by billow/);
});

test("an id of digits only is refused in both formats, because it would lose its place", async () => {
  await assert.rejects(
    askToolbox({ ids: ["2", "a"], shapedBy: ["a"] }),
    /values\/1.*must match pattern/,
  );
  await assert.rejects(
    askToolbox({ ids: ["a"], shapedBy: ["a", "1"] }),
    /things\/1.*must match pattern/,
  );
});

test("ids with a digit in them stay in the order of their strength", async () => {
  const shapedBy = ["wind-2", "1.5", "wind-1", "-1"];
  const narrowed = await askToolbox({ ids: shapedBy.toReversed(), shapedBy });
  assert.deepEqual(Object.keys(narrowed.values), shapedBy);
});

for (const inherited of ["constructor", "toString", "__proto__"]) {
  test(`${inherited} is missing like any other name that nobody wrote`, () => {
    assert.throws(
      () => run({ values, things, thing: inherited }),
      /No thing is called .*Known: moth/,
    );
    const shaped: Things = { ...things, things: { moth: { name: "Moth", values: [inherited] } } };
    assert.throws(
      () => run({ values, things: shaped, thing: "moth" }),
      /moth is shaped by .*not among the values/,
    );
  });
}

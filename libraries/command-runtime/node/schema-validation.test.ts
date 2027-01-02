import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import test, { after } from "node:test";

import { Ajv2020 } from "ajv/dist/2020.js";

import program from "../schemas/examples/program.example.json" with { type: "json" };
import schema from "../schemas/program.schema.json" with { type: "json" };
import { openFormats } from "./schema-validation.ts";

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function nextInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function escapePointerSegment(segment: string): string {
  return segment.replaceAll("~", "~0").replaceAll("/", "~1");
}

const scratch = mkdtempSync(join(tmpdir(), "schema-validation-pbt-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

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

test("a schema may carry notes that begin with x-, and no other unknown word", async () => {
  const repo = join(scratch, "notes");
  const schemas = join(repo, "libraries/items/schemas");
  mkdirSync(schemas, { recursive: true });
  const describe = (name: string, size: object): void => {
    const properties = { format: { const: name }, version: { const: 1 }, size };
    writeFileSync(
      join(schemas, `${name}.schema.json`),
      JSON.stringify({ type: "object", properties }),
    );
  };
  describe("with-notes", { type: "integer", "x-group": "Text", "x-unit": "px" });
  describe("with-same-note", { type: "integer", "x-unit": "%" });
  describe("with-property", {
    type: "object",
    properties: { "x-rate.limit": { type: "integer" } },
  });
  describe("with-slip", { type: "integer", lowest: 3 });
  const { problems, check } = await openFormats(repo, { checksEach: true });
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0] ?? "", /with-slip.*unknown keyword: "lowest"/);
  const sized = (size: unknown) => ({ format: "with-notes", version: 1, size });
  assert.doesNotThrow(() => check(sized(3), "with-notes/1", "It"));
  assert.throws(() => check(sized("3"), "with-notes/1", "It"), /is not valid with-notes/);
});

test("PBT: JSON pointer escaping, path round-trips, and format/version rejection invariants", async () => {
  const repo = join(scratch, "repo");
  const schemasDir = join(repo, "libraries/items/schemas");
  mkdirSync(schemasDir, { recursive: true });
  writeFileSync(
    join(schemasDir, "record.schema.json"),
    JSON.stringify({
      type: "object",
      required: ["format", "version", "asset", "count"],
      additionalProperties: false,
      properties: {
        format: { const: "record" },
        version: { const: 1 },
        asset: { type: "string", path: true },
        count: { type: "integer", minimum: 0 },
      },
    }),
  );

  const formats = await openFormats(repo, { checksEach: true });
  assert.deepEqual(formats.problems, []);

  const rng = createPrng(0x5c4e01);
  const keyAtoms = ["", "a/b", "x~y", "m~0/n~1", "plain", "nested-key"] as const;

  for (let trial = 0; trial < 80; trial += 1) {
    const depth = nextInt(rng, 1, 3);
    const segments: string[] = [];
    for (let idx = 0; idx < depth; idx += 1) {
      segments.push(keyAtoms[nextInt(rng, 0, keyAtoms.length - 1)] as string);
    }

    const sourceDir = join(scratch, `src-${trial}`, "sub");
    const targetDir = join(scratch, `out-${trial}`, "a", "b");
    mkdirSync(sourceDir, { recursive: true });
    mkdirSync(targetDir, { recursive: true });

    const count = nextInt(rng, 0, 500);
    const relAsset = join("..", "assets", `img-${trial}.png`);
    const expectedAbsAsset = resolve(sourceDir, relAsset);
    const leaf = { format: "record", version: 1, asset: relAsset, count };

    let envelope: unknown = leaf;
    for (let idx = segments.length - 1; idx >= 0; idx -= 1) {
      envelope = { [segments[idx] as string]: envelope };
    }

    const pointer = segments.map(escapePointerSegment).join("/");
    const envelopeFile = join(sourceDir, "bundle.json");
    writeFileSync(envelopeFile, JSON.stringify(envelope));

    const opened = formats.open(`${envelopeFile}#/${pointer}`, "record/1") as {
      format: string;
      version: number;
      asset: string;
      count: number;
    };
    assert.equal(opened.format, "record");
    assert.equal(opened.version, 1);
    assert.equal(opened.count, count);
    assert.equal(opened.asset, expectedAbsAsset);

    const outFile = join(targetDir, "saved.json");
    const serialized = formats.forFile(opened, "record/1", outFile) as {
      format: string;
      version: number;
      asset: string;
      count: number;
    };
    assert.equal(isAbsolute(serialized.asset), false);
    writeFileSync(outFile, JSON.stringify(serialized));

    const reopened = formats.open(outFile, "record/1") as {
      format: string;
      version: number;
      asset: string;
      count: number;
    };
    assert.equal(reopened.asset, expectedAbsAsset);
    assert.equal(reopened.count, count);
    assert.equal(formats.pathAt(`${outFile}#/asset`), expectedAbsAsset);

    const badDoc =
      trial % 3 === 0
        ? { format: "wrong", version: 1, asset: "a.png", count }
        : trial % 3 === 1
          ? { format: "record", version: 2, asset: "a.png", count }
          : { format: "record", version: 1, asset: "a.png", count: -1 };
    const badFile = join(sourceDir, "bad.json");
    writeFileSync(badFile, JSON.stringify(badDoc));
    assert.throws(
      () => formats.open(badFile, "record/1"),
      (thrown: unknown) => (thrown as { exitCode?: number }).exitCode === 2,
    );
  }
});

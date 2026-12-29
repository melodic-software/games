import assert from "node:assert/strict";
import test from "node:test";

import { copiesIn } from "./copies.ts";
import { valuesIn } from "./values.ts";

const copies = (one: string, other = one) =>
  copiesIn([
    ...valuesIn("games/paper-moon/fold.ts", one).facts,
    ...valuesIn("games/kites/press.ts", other).facts,
  ]);

test("a port cannot be claimed twice, and a pattern or a long number is printed only", () => {
  const source = "const usualPort = 4735; f(16777619); name.match(/^[a-z]{4,20}$/);";
  assert.deepEqual(
    copies(source).map(({ name, refused }) => [name, refused]),
    [
      ["constant usualport = 4735", false],
      ["port 4735", true],
      ["number 16777619", false],
      ["pattern /^[a-z]{4,20}$/", false],
    ],
  );
});

test("an address is printed when at least one file names it", () => {
  const use = 'open("/door");';
  assert.deepEqual(copies(use), []);
  for (const named of ['const door = "/door";', 'const ways = { door: "/door" } as const;']) {
    const matches = copies(use + named, use);
    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.refused, false);
    assert.equal(matches[0]?.places.length, 2);
  }
});

test("constants, lists and file names are printed only", () => {
  const same =
    'const resultStays = 4; const ways = ["left", "right", "up"]; const plan = "plan.json";';
  const result = copies(same);
  assert.deepEqual(
    result.map(({ name }) => name),
    [
      "constant resultstays = 4",
      "list left right up",
      'constant plan = "plan.json"',
      'file name "plan.json"',
    ],
  );
  assert.ok(result.every(({ refused }) => !refused));
});

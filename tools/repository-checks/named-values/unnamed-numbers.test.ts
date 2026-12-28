import assert from "node:assert/strict";
import test from "node:test";

import { valuesIn } from "./values.ts";

const numbersIn = (source: string) =>
  valuesIn("some.ts", source).numbers.map(({ name }) => Number.parseFloat(name));

test("a number without a name is found where it stands", () => {
  for (const [source, values] of [
    ["f(state.tick + g(3));", [3]],
    ["const isNear = angle < 0.05;", [0.05]],
    ["const f = () => { const turn = clamp(angle * 0.18, -0.09, 0.09); };", [0.18, -0.09, 0.09]],
    ["const height = () => Math.min(tall, 60);", [60]],
    ["pen.fillRect(8, 9, 10, 11);", [8, 9, 10, 11]],
    ["for (const [x, z] of [[-0.06, 0.04]]) h(x, z);", [-0.06, 0.04]],
    ["function f() { y = now + 5 * 60_000 + begun; }", [5, 60_000]],
    ["const f = () => { const most = 3 * longest; };", [3]],
    ["const lamp = { at: [f(2), 0.3] };", [2, 0.3]],
    ["const sizes = [3 * wide, 4];", [3, 4]],
    ["const wait = isLong ? 30 : 20;", [30, 20]],
    ["pen.lineWidth = 3;", [3]],
    ["switch (mode) { case 2: go(); }", [2]],
    ["f(a[at * 3 + 2]);", [3]],
    ["f(2 - a, a / 3, 5n);", [2, 3, 5]],
    ["f(Math.PI / 3, Math.PI + 4);", [3, 4]],
    ["argv.slice(3);", [3]],
    ["names.slice(2);", [2]],
    ["f(asked ?? 280);", [280]],
    ["new Set([200, 204]);", [200, 204]],
    ["f((a * Math.PI) / 180);", [180]],
    ['f(path.split("/").slice(0, 2));', [2]],
  ] as const) {
    assert.deepEqual(numbersIn(source), values, source);
  }
});

test("a name counts wherever it stands", () => {
  for (const source of [
    "const steps = [[0, 1.2], [0.3, 1.4]] as const;",
    "function f({ amount = 12 } = {}, [first = 3] = []) { return amount; }",
    "class Tower { readonly rows = 5; static #high = -7; }",
    "enum Way { up = 4 }",
    "type Two = 2 | -3; let four: 4;",
    "const names = { 3: three };",
    "const settings = { waitMs: 3 * SECOND_MS, most: Math.round(1.5 * perSecond) };",
    "let last = -40;",
    "const corners = [[...first, 0.3], [, 0.4]];",
    "f(-0.5 * a, a * -2, 0.5 - a, 180 / Math.PI, -Math.PI * 2);",
    "Number.parseInt(text, 16); JSON.stringify(all, null, 2); n.toFixed(4);",
    'n.toString(16).padStart(8, "0"); process.argv.slice(2);',
    "draw({ width: 0.4 });",
    "f(0, a - 1);",
  ]) {
    assert.deepEqual(numbersIn(source), [], source);
  }
});

test("only the function right below the address of its method may keep the numbers of it", () => {
  const address = "https://example.com/mix";
  const within = (above: string): number[] =>
    numbersIn(`${above}export const mix = (a) => a >>> 15;\nconst other = () => f(7);`);
  assert.deepEqual(within(`// ${address}, first part\n// second part\n`), [7]);
  assert.deepEqual(within(`/** Mixes: ${address} */\n`), [7]);
  assert.deepEqual(within("// Mixes\n"), [15, 7]);
  assert.deepEqual(within(`// ${address}\n\n`), [15, 7]);
  assert.deepEqual(within(`// ${address}\nexport { start };\n`), [15, 7]);
  assert.deepEqual(numbersIn(`// ${address}\nf(7);`), [7]);
  assert.deepEqual(numbersIn(`class Bag {\n  // ${address}\n  mix(a) { return a >>> 15; }\n}`), []);
});

test("each function that keeps its numbers below an address can be seen", () => {
  const source = [
    "// Mixes twice, see https://example.com/mix.",
    "const mix = (a) => (a >>> 15) * 7;",
    "// https://example.com/none",
    "const none = () => 0;",
    "const other = () => f(7);",
  ].join("\n");
  assert.deepEqual(valuesIn("some.ts", source).methods, [
    { path: "some.ts", name: "2 below https://example.com/mix", line: 2 },
  ]);
});

test("a number says its line and what stands beside it", () => {
  const source = "const f = (a) => {\n  g(a, 7);\n  return a * 0.35;\n};\n";
  assert.deepEqual(valuesIn("some.ts", source).numbers, [
    { path: "some.ts", name: "7 beside argument 2", line: 2 },
    { path: "some.ts", name: "0.35 beside *", line: 3 },
  ]);
});

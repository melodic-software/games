import assert from "node:assert/strict";
import test from "node:test";

import type { Kind } from "./facts.ts";
import { valuesIn } from "./values.ts";

const readerOf =
  (wanted: Kind) =>
  (source: string, path = "some.ts"): string[] =>
    valuesIn(path, source)
      .facts.filter(({ kind }) => kind === wanted)
      .map(({ name }) => name);

test("a pattern of six signs or more is a fact, however it is used", () => {
  const namesIn = readerOf("pattern");
  assert.deepEqual(namesIn("name.match(/^[a-z]{2}$/g); /a-z/.test(name);"), [
    "pattern /^[a-z]{2}$/",
  ]);
  assert.deepEqual(namesIn("name.replace(/fold it/gi, a); name.replace(/fold it/gi, b);"), [
    "pattern /fold it/i",
  ]);
});

test("an address or a key is a fact, and what the platform calls so is none", () => {
  const namesIn = readerOf("address or key");
  for (const [text, isFact] of [
    ["/door", true],
    ["paper-moon.volume", true],
    ["friends-wait", true],
    ["reports/latest.json", true],
    ["x-door-here", true],
    ["fold", false],
    ["Fold it: now", false],
    ["../fold.ts", false],
    ["text/html", false],
    ["index.html", false],
    ["127.0.0.1", false],
    ["0.0.0", false],
    ["http://www.w3.org/2000/svg", false],
    ["utf-8", false],
    ["content-type", false],
    ["same-origin", false],
    ["no-store", false],
    ["'unsafe-inline'", false],
  ] as const) {
    assert.deepEqual(namesIn(`open(${JSON.stringify(text)});`).length === 1, isFact, text);
  }
  const source = 'import { a } from "./a.ts"; type Way = "to-left"; open(`to-right`);';
  assert.deepEqual(namesIn(source), ['address or key "to-right"']);
});

test("a bare file name is a fact of its own kind", () => {
  const source = 'write("report.json"); write("GLOSSARY.md"); write("paper-moon.volume");';
  assert.deepEqual(readerOf("file name")(source), [
    'file name "report.json"',
    'file name "GLOSSARY.md"',
  ]);
  assert.deepEqual(readerOf("address or key")(source), ['address or key "paper-moon.volume"']);
});

test("a text is a constant alone, and an address also below a key at the top of a file", () => {
  const isConstantIn = (source: string): boolean =>
    valuesIn("some.ts", source).facts.some(
      (one) => one.kind === "address or key" && one.isConstant,
    );
  for (const [source, isConstant] of [
    ['const door = "/door";', true],
    ['const f = () => { const door = "/door" as const; };', true],
    ['export const ways = { door: { in: "/door" } } as const satisfies Ways;', true],
    ['const f = () => { const ways = { door: "/door" }; };', false],
    ['const ways = { "to/door": 1 };', false],
    ['const states = { last: "set-aside" };', false],
    ['const ways = ["/door"];', false],
    ['const way = open({ to: "/door" });', false],
  ] as const) {
    assert.equal(isConstantIn(source), isConstant, source);
  }
});

test("a number of five digits or more is a fact, without its zeros and unless its bits say all", () => {
  const namesIn = readerOf("number");
  assert.deepEqual(namesIn("f(16_777_619, -1.34712, 60_000, 65_536, 1234, 0.00012, 0xffffff);"), [
    "number 16777619",
    "number 1.34712",
  ]);
});

test("a port is a fact where a tool, a page, a script or the code gives it a name", () => {
  const namesIn = readerOf("port");
  for (const code of [
    "const usualPort = 4735;",
    "const PORTS_FOR_US = ['4735'];",
    "f({ port: 4735 });",
    'const options = { port: { type: "string", default: "4735" } };',
    "export const ports = { page: 4735 } as const;",
    "const open = (port = 4735) => port;",
    "const open = ({ port = 4735 }) => port;",
    "class Door { port = 4735; }",
  ]) {
    assert.deepEqual(namesIn(code), ["port 4735"], code);
  }
  for (const code of [
    "const viewport = 1280; const width = 4735;",
    "const port = 80; const lastPort = 65_535; const lowestPort = 1024;",
    "const port = { height: tall };",
  ]) {
    assert.deepEqual(namesIn(code), [], code);
  }
  assert.deepEqual(namesIn('{ "relay": 4730 }', "games/paper-moon/ports.json"), ["port 4730"]);
  assert.deepEqual(
    namesIn('{ "scripts": { "a": "x --port 4400" } }', "games/paper-moon/package.json"),
    ["port 4400"],
  );
  const tool = { input: { properties: { port: { default: 4735, description: "" } } } };
  assert.deepEqual(namesIn(JSON.stringify(tool), "tools/a/commands/a.tool.json"), ["port 4735"]);
  tool.input.properties.port.description = "The next port is taken too";
  assert.deepEqual(namesIn(JSON.stringify(tool), "tools/a/commands/a.tool.json"), [
    "port 4735",
    "port 4736",
  ]);
});

test("a constant and a setting with the same name and value are one fact", () => {
  const namesIn = readerOf("constant");
  assert.deepEqual(namesIn("const RESULT_STAYS = 4; let other = 5; const none = 0;"), [
    "constant resultstays = 4",
  ]);
  assert.deepEqual(
    namesIn(
      '{ "resultStays": 4, "deep": { "most": 9, "is": true } }',
      "games/paper-moon/settings.json",
    ),
    ["constant resultstays = 4", "constant most = 9"],
  );
  const twice = '{ "one": { "most": 9 }, "other": { "most": 9 } }';
  assert.deepEqual(namesIn(twice, "games/paper-moon/settings.json"), ["constant most = 9"]);
  assert.deepEqual(namesIn("const dayMs = 24 * 60 * 60 * 1000;"), ["constant dayms = 86400000"]);
});

test("a list of three texts or more is a fact in any order, unless the compiler knows it", () => {
  const namesIn = readerOf("list");
  const one = 'const ways = ["left", "right", "middle"];';
  const other = 'f(["middle", "left", "right"]);';
  assert.deepEqual(namesIn(one), namesIn(other));
  assert.deepEqual(namesIn(one), ["list left middle right"]);
  assert.deepEqual(namesIn('const ways: readonly Way[] = ["left", "right", "middle"];'), []);
  assert.deepEqual(namesIn('const w = ["left", "right", "up"] satisfies Way[];'), []);
});

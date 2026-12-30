import assert from "node:assert/strict";
import test from "node:test";

import { addTool, put, tryChecks } from "../try-checks.ts";
import { checkPorts, portsIn } from "./ports.ts";

const { accepts, refuses, elsewhere } = tryChecks((root) => {
  addTool(root, "folding");
  put(root, "experiments/paper/experiment.json", {
    question: "Will it fly?",
    measure: "Distance",
    stopRule: "One throw",
  });
}, checkPorts);
const fold = "libraries/folding/core/fold.ts";
const fly = "experiments/paper/fly.ts";
const claim = "export const usualPort = 4730;";

refuses("a port that two files claim", /fold\.ts:1 claims port 4730.*fly\.ts:1/, (root) => {
  put(root, fold, claim);
  put(root, fly, claim);
});
refuses("a port in a script that code already claimed", /port 4730.*package\.json/, (root) => {
  put(root, fold, claim);
  put(root, "package.json", { scripts: { play: "vite --port=4730" } });
});
accepts(
  "different ports in a private repository, and one port twice in its own file",
  (root) => {
    put(root, fold, `${claim} export const relayPort = 4730;`);
    put(root, fly, "export const usualPort = 4731;");
  },
  elsewhere,
);
accepts("ports in tests, fixtures and generated code", (root) => {
  put(root, fold, claim);
  for (const path of [
    "throw.test.ts",
    "fixtures/plane.ts",
    "test/plane.ts",
    "test-support/plane.ts",
    "fixture-throw.js",
    "generated/throw.ts",
  ]) {
    put(root, `experiments/paper/${path}`, claim);
  }
});

const named = (source: string, path = "some.ts"): number[] => [...portsIn(path, source).keys()];

test("code claims a port where it gives the port a name", () => {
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
    assert.deepEqual(named(code), [4735], code);
  }
  for (const code of [
    "const viewport = 1280; const width = 4735;",
    "const port = 80; const lastPort = 65_535; const lowestPort = 1024;",
    "const port = { height: tall };",
  ]) {
    assert.deepEqual(named(code), [], code);
  }
});
test("a list of ports, a script and a tool claim ports", () => {
  assert.deepEqual(named('{ "relay": 4730 }', "games/paper-moon/ports.json"), [4730]);
  const scripts = '{ "scripts": { "a": "x --port 4400" } }';
  assert.deepEqual(named(scripts, "games/paper-moon/package.json"), [4400]);
  const tool = { input: { properties: { port: { default: 4735, description: "" } } } };
  assert.deepEqual(named(JSON.stringify(tool), "tools/a/commands/a.tool.json"), [4735]);
  tool.input.properties.port.description = "The next port is taken too";
  const both = named(JSON.stringify(tool), "tools/a/commands/a.tool.json");
  assert.deepEqual(new Set(both), new Set([4735, 4736]));
});

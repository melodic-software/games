import assert from "node:assert/strict";
import test from "node:test";

import { addTool, put, tryRules } from "../try-rules.ts";
import { checkPorts, portsIn } from "./ports.ts";

const { accepts, refuses } = tryRules((root) => {
  addTool(root, "folding");
  addTool(root, "paper");
}, checkPorts);
const fold = "libraries/folding/core/fold.ts";
const fly = "libraries/paper/core/fly.ts";
const claim = "export const usualPort = 4730;";

refuses("a port that two files claim", /fold\.ts:1 claims port 4730.*fly\.ts:1/, (root) => {
  put(root, fold, claim);
  put(root, fly, claim);
});
refuses("a port in a script that code already claimed", /port 4730.*package\.json/, (root) => {
  put(root, fold, claim);
  put(root, "package.json", { scripts: { play: "vite --port=4730" } });
});
refuses(
  "a port in a list of ports that code also claims",
  /ports\.json:\d+ claims port 4730/,
  (root) => {
    put(root, fold, claim);
    put(root, "libraries/paper/core/ports.json", { relay: 4730 });
  },
);
refuses(
  "a port of a tool that code also claims",
  /fly\.tool\.json:\d+ claims port 4730/,
  (root) => {
    put(root, fold, claim);
    put(root, "libraries/paper/commands/fly.tool.json", {
      input: { properties: { port: { default: 4730 } } },
    });
  },
);
refuses(
  "an address of this computer with a port that other code claims",
  /fold\.ts:1 claims port 4730.*fly\.ts:2/,
  (root) => {
    put(root, fold, claim);
    put(root, fly, '\nexport const relay = "ws://127.0.0.1:4730/room";');
  },
);
refuses(
  "one port for two entries of a list of ports",
  /ports\.json:2 claims port 4730, as \S+ports\.json:4 does/,
  (root) =>
    put(
      root,
      "libraries/paper/core/ports.json",
      '{\n  "page": 4730,\n  "other": 47300,\n  "relay": 4730\n}\n',
    ),
);
refuses("one port for two scripts of a manifest", /package\.json:\d+ claims port 4730/, (root) =>
  put(root, "package.json", { scripts: { play: "vite --port=4730", serve: "node a --port 4730" } }),
);
refuses("one port for two scripts on one line", /package\.json:1 claims port 4730/, (root) =>
  put(root, "package.json", '{ "scripts": { "a": "x --port 4730", "b": "y --port 4730" } }\n'),
);
accepts("one port twice in one script", (root) =>
  put(root, "package.json", { scripts: { serve: "node a --port 4730 || node b --port 4730" } }),
);
accepts("different ports, and one port twice in one file of code", (root) => {
  put(root, fold, `${claim} export const relayPort = 4730;`);
  put(root, fly, "export const usualPort = 4731;");
});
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
    put(root, `libraries/paper/core/${path}`, claim);
  }
});

const named = (source: string, path = "some.ts"): number[] =>
  portsIn(path, source).map(({ port }) => port);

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
    'const page = "http://localhost:4735/";',
    "const page = `http://[::1]:4735/`;",
    'proxy({ "/relay": "ws://127.0.0.1:4735" });',
  ]) {
    assert.deepEqual(named(code), [4735], code);
  }
  for (const code of [
    "const viewport = 1280; const width = 4735;",
    "const port = 80; const lastPort = 65_535; const lowestPort = 1024;",
    "const port = { height: tall };",
    "let port: number;",
    "const [, port] = list;",
    'const page = "http://example.com:4735/";',
    'const page = "http://my-localhost:4735/";',
    'const page = "http://localhost:80/"; const time = "127.0.0.1:47351234";',
    'const page = "http://localhost:" + place;',
  ]) {
    assert.deepEqual(named(code), [], code);
  }
});
test("a list of ports, a script and a tool claim ports", () => {
  assert.deepEqual(named('{ "relay": 4730 }', "libraries/paper/ports.json"), [4730]);
  const scripts = '{ "scripts": { "a": "x --port 4400" } }';
  assert.deepEqual(named(scripts, "libraries/paper/package.json"), [4400]);
  const tool = { input: { properties: { port: { default: 4735, description: "" } } } };
  assert.deepEqual(named(JSON.stringify(tool), "tools/a/commands/a.tool.json"), [4735]);
  tool.input.properties.port.description = "The next port is taken too";
  const both = named(JSON.stringify(tool), "tools/a/commands/a.tool.json");
  assert.deepEqual(new Set(both), new Set([4735, 4736]));
  for (const input of [undefined, {}, { properties: { height: { default: 4735 } } }]) {
    assert.deepEqual(named(JSON.stringify({ input }), "tools/a/commands/a.tool.json"), []);
  }
});

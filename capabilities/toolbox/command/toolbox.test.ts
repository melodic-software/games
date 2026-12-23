import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import test, { after } from "node:test";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { openToolbox } from "./tools.ts";

const here = import.meta.dirname;
const contract = join(here, "../contract");
const scratch = mkdtempSync(join(tmpdir(), "toolbox-test-"));
after(() => rmSync(scratch, { recursive: true }));

/** Nobody's own settings may change what these tests see. */
const env = { ...process.env, XDG_CONFIG_HOME: join(scratch, "person") };
process.env["XDG_CONFIG_HOME"] = env.XDG_CONFIG_HOME;

/** A repository with the two tools of the example, and nothing else. */
function newRepository(name: string): string {
  const root = join(scratch, name);
  cpSync(join(here, "example"), join(root, "experiments/berries"), { recursive: true });
  return root;
}
const shared = newRepository("shared");
const berries = join(shared, "experiments/berries");
const basket = join(berries, "basket.json");

const door = (root: string, ...words: string[]): string[] => [
  join(here, "toolbox.ts"),
  "--root",
  root,
  ...words,
];
const shell = (root: string, ...words: string[]) =>
  spawnSync(process.execPath, door(root, ...words), { encoding: "utf8", env });
const countsIn = (answer: unknown): number[] =>
  (answer as { berries: { count: number }[] }).berries.map(({ count }) => count);

test("a shell chains two tools through a file, and paths inside it still lead to the same place", () => {
  const picked = join(scratch, "shell/picked.json");
  const words = ["pick-berries", "--basket", basket, "--color", "red"];
  const first = shell(shared, ...words, "--save-to", picked, "--json");
  assert.deepEqual(JSON.parse(first.stdout), { savedTo: picked });
  const { picture } = JSON.parse(readFileSync(picked, "utf8"));
  assert.equal(isAbsolute(picture), false);
  assert.equal(join(dirname(picked), picture), join(berries, "pictures/basket.png"));
  const second = shell(shared, "share-berries", "--basket", picked, "--people", "2", "--json");
  const share = JSON.parse(second.stdout);
  assert.deepEqual(countsIn(share), [3]);
  assert.equal(share.picture, join(berries, "pictures/basket.png"));
});

test("an MCP client chains the same tools through a file", async () => {
  const client = new Client({ name: "test", version: "0.0.0" });
  const [command, args] = [process.execPath, door(shared, "mcp")];
  await client.connect(new StdioClientTransport({ command, args, env }));
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map(({ name, outputSchema }) => [name, Boolean(outputSchema)]),
      [
        ["pick-berries", true],
        ["share-berries", true],
      ],
    );
    const saveTo = join(scratch, "mcp.json");
    await client.callTool({ name: "pick-berries", arguments: { basket, color: "red", saveTo } });
    const answer = await client.callTool({
      name: "share-berries",
      arguments: { basket: saveTo, people: 2, rounding: "exact" },
    });
    assert.deepEqual(countsIn(answer.structuredContent), [3.5]);
    const wrong = await client.callTool({
      name: "share-berries",
      arguments: { basket: join(contract, "settings.example.json"), people: 2 },
    });
    assert.equal(wrong.isError, true);
    assert.match(JSON.stringify(wrong.content), /is settings\/1, but basket\/1 is needed/);
  } finally {
    await client.close();
  }
});

test("a later setting wins: default, repository, game, person, command", async () => {
  const root = newRepository("settings");
  const example = JSON.parse(readFileSync(join(contract, "settings.example.json"), "utf8"));
  const settle = (folder: string, rounding: string): string => {
    mkdirSync(folder, { recursive: true });
    const settings = { ...example, settings: { rounding } };
    writeFileSync(join(folder, "settings.json"), JSON.stringify(settings));
    return folder;
  };
  const toolbox = await openToolbox(root);
  const shares = async (given: object) =>
    countsIn(await toolbox.call("share-berries", { basket, people: 2, ...given }));
  assert.deepEqual(await shares({}), [3, 2]);
  settle(root, example.settings.rounding);
  assert.deepEqual(await shares({}), [4, 2]);
  const game = settle(join(root, "games/orchard"), "exact");
  assert.deepEqual(await shares({ game }), [3.5, 2]);
  const person = settle(join(env.XDG_CONFIG_HOME, "toolbox"), "down");
  try {
    assert.deepEqual(await shares({ game }), [3, 2]);
    assert.deepEqual(await shares({ game, rounding: "up" }), [4, 2]);
    const { stdout } = shell(root, "share-berries", "--help");
    assert.match(stdout, /--rounding <down\|exact\|up>/);
    assert.match(stdout, /Now "down", from .+toolbox.settings\.json/);
  } finally {
    rmSync(person, { recursive: true });
  }
});

test("a list names every tool, so that nobody writes a script twice", () => {
  const { stdout, status } = shell(shared);
  assert.equal(status, 0);
  assert.match(stdout, /^pick-berries +Keep only the berries of one color$/m);
  assert.match(stdout, /^share-berries +Divide the berries/m);
  const unknown = shell(shared, "nothing-like-it");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Nothing is called "nothing-like-it"/);
});

test("a wrong folder is named, instead of an empty list", () => {
  const { stderr, status } = shell(join(scratch, "nowhere"));
  assert.equal(status, 2);
  assert.match(stderr, /There is no folder ".*nowhere"/);
});

test("a tool that is linked from another repository is found too", async () => {
  const root = join(scratch, "linked");
  mkdirSync(join(root, "experiments"), { recursive: true });
  symlinkSync(berries, join(root, "experiments/berries"), "junction");
  mkdirSync(join(root, "capabilities"));
  symlinkSync(join(here, ".."), join(root, "capabilities/toolbox"), "junction");
  const toolbox = await openToolbox(root);
  assert.deepEqual(toolbox.problems, []);
  assert.deepEqual([...toolbox.tools.keys()], ["pick-berries", "share-berries"]);
  const answer = await toolbox.call("share-berries", { basket, people: 7 });
  assert.deepEqual(countsIn(answer), [1, 0]);
});

test("a tool takes a part of a file, also when the name of that part is empty", async () => {
  const whole = JSON.parse(readFileSync(basket, "utf8"));
  const few = { ...whole, berries: [{ color: "red", count: 1 }] };
  const lunch = join(scratch, "lunch.json");
  writeFileSync(lunch, JSON.stringify({ basket: { ...whole, "": few }, "a/b": few }));
  const { call } = await openToolbox(shared);
  const picked = async (place: string) =>
    countsIn(await call("pick-berries", { basket: `${lunch}#/${place}`, color: "red" }));
  assert.deepEqual(await picked("basket/"), [1]);
  assert.deepEqual(await picked("a~1b"), [1]);
  await assert.rejects(picked("dinner"), /is undefined\/undefined, but basket\/1 is needed/);
});

test("an answer that means no is still given, and a shell can tell it apart", () => {
  const { stdout, status } = shell(
    ...[shared, "pick-berries", "--basket", basket, "--color", "green", "--json"],
  );
  assert.deepEqual(countsIn(JSON.parse(stdout)), []);
  assert.equal(status, 1);
});

test("a wrong argument is named before the tool runs", () => {
  const few = shell(shared, "share-berries", "--basket", basket);
  assert.equal(few.status, 2);
  assert.match(few.stderr, /must have required property 'people'/);
  const words = ["share-berries", "--basket", basket, "--people", "2", "--rounding", "sideways"];
  assert.match(shell(shared, ...words).stderr, /Choose from: down, exact, up/);
});

test("one broken tool is named, and the others still work", async () => {
  const root = newRepository("broken");
  const home = join(root, "experiments/berries");
  const card = JSON.parse(readFileSync(join(contract, "tool.example.json"), "utf8"));
  const describe = (name: string, change: object): void =>
    writeFileSync(join(home, `${name}.tool.json`), JSON.stringify({ ...card, ...change }));
  describe("good", {});
  describe("later", { version: 2 });
  describe("wrong", { writes: "basket" });
  const toolbox = await openToolbox(root);
  assert.deepEqual([...toolbox.tools.keys()], ["good", "pick-berries", "share-berries"]);
  assert.equal(toolbox.problems.length, 2);
  assert.match(toolbox.problems.join("\n"), /later\.tool\.json: \/version/);
  assert.match(toolbox.problems.join("\n"), /wrong\.tool\.json: \/writes/);
});

test("a tool asks another one for help by its name", async () => {
  const root = newRepository("asking");
  const home = join(root, "experiments/berries");
  const card = {
    summary: "Keep only the blue berries",
    input: {
      type: "object",
      required: ["basket"],
      properties: { basket: { description: "Every berry.", path: true, type: "string" } },
    },
    writes: "basket/1",
  };
  writeFileSync(join(home, "pick-blue.tool.json"), JSON.stringify(card));
  writeFileSync(
    join(home, "pick-blue.ts"),
    'export const run = ({ basket }, { call }) => call("pick-berries", { basket, color: "blue" });\n',
  );
  const { call } = await openToolbox(root);
  assert.deepEqual(countsIn(await call("pick-blue", { basket })), [4]);
});

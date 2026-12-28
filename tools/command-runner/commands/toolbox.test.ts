import assert from "node:assert/strict";
import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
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
import { basename, dirname, isAbsolute, join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { type Given, openToolbox } from "@melodic-software/command-runtime";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const here = import.meta.dirname;
const exampleOf = (name: string): string =>
  fileURLToPath(import.meta.resolve(`@melodic-software/command-runtime/${name}.example.json`));
const toolSchema = fileURLToPath(
  import.meta.resolve("@melodic-software/command-runtime/tool.schema.json"),
);
const scratch = mkdtempSync(join(tmpdir(), "toolbox-test-"));
after(() => rmSync(scratch, { recursive: true }));

/** Nobody's own settings may change what these tests see. */
const env = { ...process.env, XDG_CONFIG_HOME: join(scratch, "person") };
Object.assign(process.env, { XDG_CONFIG_HOME: env.XDG_CONFIG_HOME });

/** A repository with the two tools of the example, and nothing else. */
function newRepository(name: string): string {
  const root = join(scratch, name);
  cpSync(join(here, "../node/examples"), join(root, "experiments/berries"), { recursive: true });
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

/** Gives an agent's connection to the tools, and everything that was said on standard error. */
async function overMcp(
  root: string,
  use: (client: Client, warnings: () => string) => Promise<void>,
): Promise<void> {
  const client = new Client({ name: "test", version: "0.0.0" });
  const [command, args] = [process.execPath, door(root, "mcp")];
  const transport = new StdioClientTransport({ command, args, env, stderr: "pipe" });
  let warnings = "";
  transport.stderr?.on("data", (text) => {
    warnings += text;
  });
  await client.connect(transport);
  try {
    await use(client, () => warnings);
  } finally {
    await client.close();
  }
}

test("an MCP client chains the same tools through a file", () =>
  overMcp(shared, async (client) => {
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
      arguments: { basket: exampleOf("settings"), people: 2 },
    });
    assert.equal(wrong.isError, true);
    assert.match(JSON.stringify(wrong.content), /is settings\/1, but basket\/1 is needed/);
  }));

test("an argument that runs a command works in a shell, and is refused over MCP", async () => {
  const root = newRepository("shell-only");
  const card = join(root, "experiments/berries/pick-berries.tool.json");
  const described = JSON.parse(readFileSync(card, "utf8"));
  described.input.properties.serve = { type: "string", shellOnly: true };
  writeFileSync(card, JSON.stringify(described));
  described.input.required.push("serve");
  writeFileSync(card.replace("pick-berries", "buy-berries"), JSON.stringify(described));
  const picks = { basket, color: "red" };
  const words = ["--basket", basket, "--color", "red", "--serve", "true", "--json"];
  assert.deepEqual(countsIn(JSON.parse(shell(root, "pick-berries", ...words).stdout)), [7]);
  await overMcp(root, async (client) => {
    const { tools } = await client.listTools();
    assert.doesNotMatch(JSON.stringify(tools), /serve|shellOnly/);
    assert.ok(!tools.some(({ name }) => name === "buy-berries"), "nobody could call it there");
    const allowed = await client.callTool({ name: "pick-berries", arguments: picks });
    assert.deepEqual(countsIn(allowed.structuredContent), [7]);
    const refused = await client.callTool({
      name: "pick-berries",
      arguments: { ...picks, serve: "true" },
    });
    assert.equal(refused.isError, true);
    assert.match(JSON.stringify(refused.content), /additional|unrecognized/i);
  });
});

test("a later setting wins: default, repository, game, person, command", async () => {
  const root = newRepository("settings");
  const example = JSON.parse(readFileSync(exampleOf("settings"), "utf8"));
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

test("an empty XDG_CONFIG_HOME counts as none, so no folder that happens to be here is read", () => {
  const root = newRepository("no-config-home");
  for (const [folder, rounding] of [
    ["toolbox", "up"],
    [".config/toolbox", "exact"],
  ] as const) {
    mkdirSync(join(root, folder), { recursive: true });
    const settings = { format: "settings", version: 1, settings: { rounding } };
    writeFileSync(join(root, folder, "settings.json"), JSON.stringify(settings));
  }
  const { stdout } = spawnSync(process.execPath, door(root, "share-berries", "--help"), {
    encoding: "utf8",
    cwd: root,
    env: { ...env, XDG_CONFIG_HOME: "", HOME: root },
  });
  assert.match(stdout, /Now "exact", from .+\.config.toolbox.settings\.json/);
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
  mkdirSync(join(root, "tools"));
  symlinkSync(join(here, ".."), join(root, "tools/command-runner"), "junction");
  mkdirSync(join(root, "libraries/command-runtime/schemas"), { recursive: true });
  symlinkSync(toolSchema, join(root, "libraries/command-runtime/schemas/tool.schema.json"));
  const toolbox = await openToolbox(root);
  assert.deepEqual(toolbox.problems, []);
  assert.deepEqual([...toolbox.tools.keys()], ["pick-berries", "share-berries"]);
  const answer = await toolbox.call("share-berries", { basket, people: 7 });
  assert.deepEqual(countsIn(answer), [1, 0]);
});

test("a setting chooses between what another package offers, and nothing behind its doors", async () => {
  const root = newRepository("adapters-by-name");
  const ways = join(root, "libraries/ways");
  cpSync(join(root, "experiments/berries/rounding"), join(ways, "node"), { recursive: true });
  const doors = { "./rounding/up.ts": "./node/up.ts", "./rounding/down.ts": "./node/down.ts" };
  const others = { "./clock.ts": "./node/up.ts", "./rounding/late/up.ts": "./node/up.ts" };
  const manifest = { name: "@orchard/ways", type: "module", exports: { ...doors, ...others } };
  writeFileSync(join(ways, "package.json"), JSON.stringify(manifest));
  mkdirSync(join(root, "node_modules/@orchard"), { recursive: true });
  symlinkSync(ways, join(root, "node_modules/@orchard/ways"), "junction");
  const file = join(root, "experiments/berries/share-berries.tool.json");
  const card = JSON.parse(readFileSync(file, "utf8"));
  const name = (adapters: string): void => {
    card.settings.rounding.adapters = adapters;
    writeFileSync(file, JSON.stringify(card));
  };

  name("@orchard/ways/rounding");
  const { call, problems, tools } = await openToolbox(root);
  assert.deepEqual(problems, []);
  const setting = tools.get("share-berries")?.takes.properties.rounding;
  assert.deepEqual(setting?.enum, ["down", "up"]);
  const share = (rounding: string) => call("share-berries", { basket, people: 2, rounding });
  assert.deepEqual(countsIn(await share("up")), [4, 2]);
  await assert.rejects(share("exact"), /There is no "exact" here. Choose from: down, up/);

  name("@orchard/ways/node");
  const closed = await openToolbox(root);
  assert.match(closed.problems.join(), /There is no adapter in @orchard\/ways\/node/);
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

test("A file from before a new version of its format could not be read any more.", async () => {
  const root = join(scratch, "older");
  const [contracts, command] = ["schemas", "commands"].map((name) => {
    const folder = join(root, "libraries/lunch", name);
    mkdirSync(folder, { recursive: true });
    return folder;
  });
  const put = (folder: string | undefined, name: string, content: object): string => {
    const path = join(folder ?? root, name);
    writeFileSync(path, JSON.stringify(content));
    return path;
  };
  for (const [version, dish] of [
    [1, "food"],
    [2, "dish"],
  ] as const) {
    put(contracts, `lunch-${version}.schema.json`, {
      type: "object",
      required: [dish],
      properties: { format: { const: "lunch" }, version: { const: version } },
    });
  }
  put(command, "eat.tool.json", {
    summary: "Eat",
    input: { type: "object", properties: { lunch: { reads: ["lunch/2", "lunch/1"] } } },
    writes: "lunch/2",
  });
  writeFileSync(
    join(command ?? root, "eat.ts"),
    'export const run = ({ lunch }) => ({ format: "lunch", version: 2, dish: lunch.dish ?? lunch.food });\n',
  );
  const { call, problems, tools } = await openToolbox(root);
  assert.deepEqual(problems, []);
  assert.match(JSON.stringify(tools.get("eat")?.takes), /"Path of a lunch\/2 or lunch\/1 file\."/);
  const eat = async (lunch: object) =>
    ((await call("eat", { lunch: put(root, "lunch.json", lunch) })) as { dish?: string }).dish;
  assert.equal(await eat({ format: "lunch", version: 1, food: "soup" }), "soup");
  assert.equal(await eat({ format: "lunch", version: 2, dish: "rice" }), "rice");
  await assert.rejects(eat({ format: "lunch", version: 1, dish: "rice" }), /not valid lunch\/1/);
  await assert.rejects(eat({ format: "lunch", version: 3 }), /is lunch\/3, but lunch\/2 is needed/);
  const both = put(root, "both.json", { "": { format: "lunch", version: 1, food: "peas" } });
  assert.deepEqual(await call("eat", { lunch: `${both}#/` }), {
    format: "lunch",
    version: 2,
    dish: "peas",
  });
});

test("a repository uses the tools and formats of another one, and its own come first", async () => {
  const [root, other] = [join(scratch, "borrowing"), newRepository("lending")];
  const put = (path: string, content: string | object): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(
      join(root, path),
      typeof content === "string" ? content : JSON.stringify(content),
    );
  };
  const home = "https://raw.githubusercontent.com/melodic-software/games/main/experiments/berries";
  const sum = (name: string) => ({
    type: "object",
    required: [name],
    properties: {
      format: { const: "sum" },
      version: { const: 1 },
      [name]: { $ref: `${home}/schemas/basket.schema.json#/properties/berries` },
    },
  });
  put("../lending/experiments/berries/schemas/sum.schema.json", sum("theirs"));
  put("libraries/sums/schemas/sum.schema.json", sum("ours"));
  put("libraries/sums/commands/add.tool.json", {
    summary: "Add",
    input: { type: "object", properties: { basket: { reads: "basket/1" }, color: {} } },
    writes: "sum/1",
  });
  put(
    "libraries/sums/commands/add.ts",
    `export const run = ({ basket, color = "blue" }) =>
      ({ format: "sum", version: 1, ours: [{ ...basket.berries[0], color }] });\n`,
  );
  const { call, problems } = await openToolbox(root, { beside: other });
  assert.deepEqual(problems, []);
  assert.deepEqual(await call("add", { basket }), {
    format: "sum",
    version: 1,
    ours: [{ color: "blue", count: 7 }],
  });
  await assert.rejects(call("add", { basket, color: 1 }), /ours\S+color/);
  const alone = (await openToolbox(root)).problems;
  assert.match(alone.join("\n"), /Unable to resolve .*\n.*No contract describes sum\/1/);

  put("experiments/berries/share-berries.tool.json", {
    summary: "Our own way to share",
    input: { type: "object", properties: {} },
    writes: "sum/1",
  });
  put("experiments/berries/share-berries.ts", 'export const run = (_, { call }) => call("add");\n');
  const both = await openToolbox(root, { beside: other });
  assert.deepEqual([...both.tools.keys()], ["share-berries", "add", "pick-berries"]);
  assert.equal(both.tools.get("share-berries")?.summary, "Our own way to share");
  assert.deepEqual(both.problems, []);
  const picked = shell(
    root,
    "--beside",
    other,
    "pick-berries",
    "--basket",
    basket,
    "--color",
    "red",
  );
  assert.equal(picked.status, 0, picked.stderr);

  const asked = ["add", "--basket", basket, "--json"];
  assert.equal(shell(root, "--beside", other, ...asked).status, 0);
  assert.match(shell(root, "--beside", other, "mcp", "--help").stdout, /--beside ".*lending" mcp/);
  const nowhere = shell(root, "--beside", join(scratch, "nowhere"), ...asked);
  assert.deepEqual([nowhere.status, nowhere.stderr.includes("Write --beside <folder>")], [2, true]);
});

test("a folder may have # and % in its name", async () => {
  const root = newRepository("C#/50%20off");
  const { call } = await openToolbox(root);
  assert.deepEqual(countsIn(await call("pick-berries", { basket, color: "red" })), [7]);
  const home = join(root, "experiments/berries");
  const inside = join(home, "basket.json");
  assert.deepEqual(countsIn(await call("pick-berries", { basket: inside, color: "red" })), [7]);
  const lunch = join(home, "lunch.json");
  writeFileSync(lunch, JSON.stringify({ basket: JSON.parse(readFileSync(basket, "utf8")) }));
  const part = await call("pick-berries", { basket: `${lunch}#/basket`, color: "red" });
  assert.deepEqual(countsIn(part), [7]);
});

test("a path in a file that is missing, broken or without it is refused", async () => {
  const root = newRepository("paths");
  const card = {
    summary: "Look at a picture",
    input: { type: "object", properties: { picture: { type: "string", path: true } } },
    writes: "basket/1",
  };
  writeFileSync(join(root, "experiments/berries/look.tool.json"), JSON.stringify(card));
  writeFileSync(
    join(root, "experiments/berries/look.ts"),
    'export const run = ({ picture }) => ({ format: "basket", version: 1, picture, berries: [] });\n',
  );
  const { call } = await openToolbox(root);
  const { picture } = (await call("look", { picture: `${basket}#/picture` })) as {
    picture?: string;
  };
  assert.equal(picture, join(berries, "pictures/basket.png"));
  const [missing, broken] = [join(scratch, "missing.json"), join(scratch, "broken.json")];
  writeFileSync(broken, "{");
  for (const [place, message] of [
    [`${missing}#/picture`, /^Could not read .*missing\.json/],
    [`${broken}#/picture`, /^Could not read .*broken\.json/],
    [`${basket}#/constructor/name`, /is not a path/],
  ] as const) {
    await assert.rejects(call("look", { picture: place }), { message, exitCode: 2 });
  }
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

test("a number where a name belongs is refused like a wrong name", async () => {
  const root = newRepository("numbers");
  const { call } = await openToolbox(root);
  await assert.rejects(call("share-berries", { basket, people: 2, game: 42 }), {
    message: /arguments\/game must be string/,
    exitCode: 2,
  });
  const settings = { format: "settings", version: 1, settings: { rounding: 42 } };
  writeFileSync(join(root, "settings.json"), JSON.stringify(settings));
  await assert.rejects(call("share-berries", { basket, people: 2 }), {
    message: /There is no "42" here\. Choose from: down, exact, up/,
    exitCode: 2,
  });
});

test("what is wrong in a file is named, with what would be right", async () => {
  const wrong = join(scratch, "wrong-basket.json");
  const document = { format: "basket", version: 1, berries: [{ colors: "red", count: 1 }] };
  writeFileSync(wrong, JSON.stringify(document));
  const { call } = await openToolbox(shared);
  await assert.rejects(call("pick-berries", { basket: wrong, color: "red" }), {
    message: /berries\/0 must have required property 'color'; .*: "colors" \(known: color, count\)/,
    exitCode: 2,
  });
});

const ripened: Given = JSON.parse(readFileSync(exampleOf("tool-event"), "utf8"));

function newToolThatWaitsForListener(name: string, event: Given): string {
  const root = newRepository(name);
  const home = join(root, "experiments/berries");
  const card = {
    summary: "Watch the bush until somebody comes",
    input: { type: "object", properties: {} },
    writes: "basket/1",
  };
  const basketOf = { format: "basket", version: 1, berries: [] };
  writeFileSync(join(home, "watch-bush.tool.json"), JSON.stringify(card));
  writeFileSync(
    join(home, "watch-bush.ts"),
    `export async function run(_given, { tell }) {
      tell(${JSON.stringify(event)});
      await new Promise((heard) => process.stdin.once("data", heard));
      process.stdin.pause();
      return ${JSON.stringify(basketOf)};
    }`,
  );
  return root;
}

test("events are heard while the tool still works, one line each", async () => {
  const text = "Three berries\nare ripe";
  const root = newToolThatWaitsForListener("events", { ...ripened, text });
  const listen = async (...flags: string[]): Promise<string> => {
    const child = spawn(process.execPath, door(root, "watch-bush", ...flags), {
      env,
      timeout: 10_000,
    });
    let heard = "";
    for await (const piece of child.stdout.setEncoding("utf8")) {
      if (heard === "") {
        child.stdin.end("I heard it");
      }
      heard += piece;
    }
    return heard;
  };
  assert.match(await listen(), /^Three berries are ripe\n\{ format: 'basket'/);
  const [first = "", last = "", ...more] = (await listen("--json")).trimEnd().split("\n");
  assert.deepEqual(JSON.parse(first), { ...ripened, text });
  assert.equal(JSON.parse(last).format, "basket");
  assert.deepEqual(more, []);
});

test("an event that is not in the one format of events is refused", async () => {
  const { text: _text, ...silent } = ripened;
  for (const [name, event, message] of [
    [
      "another-format",
      { ...ripened, format: "bush-event" },
      /^The event of watch-bush is bush-event\/1/,
    ],
    ["without-words", silent, /^The event of watch-bush .* required property 'text'/],
    ["beside-data", { ...ripened, ripe: 3 }, /^The event of watch-bush .*"ripe"/],
  ] as const) {
    const { call } = await openToolbox(newToolThatWaitsForListener(name, event as Given));
    await assert.rejects(call("watch-bush", {}), { message });
  }
});

test("each broken tool is named and left out, and the others still work through both doors", async () => {
  const root = newRepository("broken");
  const home = join(root, "experiments/berries");
  const card = JSON.parse(readFileSync(exampleOf("tool"), "utf8"));
  const describe = (name: string, change: object): void =>
    writeFileSync(join(home, `${name}.tool.json`), JSON.stringify({ ...card, ...change }));
  const takes = (argument: object, more = {}) => ({
    input: { type: "object", properties: { thing: argument }, ...more },
  });
  const setting = (schema: object) => ({
    settings: { how: { description: "How it is done.", ...schema } },
  });
  const format = (name: string, thing: object, more = {}): void =>
    writeFileSync(
      join(home, `schemas/${name}.schema.json`),
      JSON.stringify({
        type: "object",
        properties: { format: { const: name }, version: { const: 1 }, thing },
        ...more,
      }),
    );
  const node = { $ref: "#/$defs/node" };
  format("wholenumber", { type: "wholenumber" });
  format("tree", node, {
    $defs: { node: { type: "object", properties: { branches: { type: "array", items: node } } } },
  });
  mkdirSync(join(home, "empty"));
  const broken: Record<string, [change: object, reason: RegExp]> = {
    "later-version": [{ version: 2 }, /\/version/],
    "writes-no-format": [{ writes: "basket" }, /\/writes/],
    "writes-unknown": [{ writes: "lunch/1" }, /No contract describes lunch\/1/],
    "writes-broken": [{ writes: "wholenumber/1" }, /No contract describes wholenumber\/1/],
    "writes-itself": [{ writes: "tree/1" }, /No contract describes tree\/1/],
    "reads-unknown": [takes({ reads: "lunch/1" }), /No contract describes lunch\/1/],
    "reads-deep": [takes({ type: "array", items: { reads: "lunch/1" } }), /describes lunch\/1/],
    "word-misspelled": [takes({ read: "basket/1" }), /unknown keyword: "read"/],
    "type-misspelled": [takes({ type: "wholenumber" }), /thing\/type must be equal to one of/],
    "path-refused": [takes({ type: "string", path: false }), /"path" value is invalid/],
    "required-unknown": [takes({ type: "string" }, { required: ["thin"] }), /"thin" is required/],
    "flag-taken": [
      { input: { type: "object", properties: { json: { type: "string" } } } },
      /"json" is named twice, or is an argument that every tool has/,
    ],
    "no-folder": [setting({ adapters: "./nowhere", default: "a" }), /no adapter in .+nowhere/],
    "no-adapter": [setting({ adapters: "./empty", default: "a" }), /no adapter in .+empty/],
    "default-unknown": [setting({ adapters: "./rounding", default: "a" }), /defaults\/how must/],
    "no-package": [setting({ adapters: "@orchard/none/ways", default: "a" }), /'@orchard\/none'/],
    "default-type": [setting({ type: "number", default: "a" }), /defaults\/how must be number/],
    "no-misspelled": [{ saysNo: { parts: {} } }, /unknown keyword: "parts"/],
    mcp: [{}, /Give the tool another name/],
  };
  describe("good", {});
  const choice = { anyOf: [{ required: ["thing"] }, { required: ["game"] }], $defs: { node: {} } };
  describe("good-choice", takes({ ...node, default: "a" }, choice));
  for (const [name, [change]] of Object.entries(broken)) {
    describe(name, change);
  }
  const working = ["good-choice", "good", "pick-berries", "share-berries"];

  const { tools, problems } = await openToolbox(root);
  assert.deepEqual([...tools.keys()], working);
  const about = (file: string) => problems.filter((line) => line.includes(file)).join("\n");
  for (const [name, [, reason]] of Object.entries(broken)) {
    assert.match(about(`/${name}.tool.json: `), reason);
  }
  assert.match(about("/wholenumber.schema.json: "), /thing\/type must be equal to one of/);
  assert.match(about("/tree.schema.json: "), /Circular/);
  assert.equal(problems.length, Object.keys(broken).length + 2);

  const { stdout, stderr } = shell(root);
  assert.match(stdout, /^good /m);
  assert.doesNotMatch(stdout, /^(reads|writes|type|word)-/m);
  assert.equal(stderr, `${problems.join("\n")}\n`);

  const picked = shell(root, "pick-berries", "--basket", basket, "--color", "red", "--json");
  assert.deepEqual([picked.status, countsIn(JSON.parse(picked.stdout))], [0, [7]]);
  assert.equal(picked.stderr, `${about("/tree.schema.json: ")}\n`);
  const called: Record<string, RegExp | undefined> = {
    "writes-broken": /The contract of wholenumber\/1 is wrong: .*\/thing\/type must/,
    "reads-deep": broken["reads-deep"]?.[1],
    "default-type": broken["default-type"]?.[1],
  };
  for (const [name, reason = /never/] of Object.entries(called)) {
    const refused = shell(root, name);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, reason);
    assert.match(refused.stderr, new RegExp(`Nothing is called "${name}"`));
  }

  await overMcp(root, async (client, warnings) => {
    const offered = await client.listTools();
    assert.deepEqual(
      offered.tools.map(({ name }) => name),
      working,
    );
    const answer = await client.callTool({
      name: "pick-berries",
      arguments: { basket, color: "red" },
    });
    assert.deepEqual(countsIn(answer.structuredContent), [7]);
    assert.equal(warnings(), stderr);
  });
});

async function talkTo(words: string[], act: (child: ChildProcessWithoutNullStreams) => void) {
  const child = spawn(process.execPath, words, { env, timeout: 20_000 });
  let complaint = "";
  child.stderr.setEncoding("utf8").on("data", (piece) => {
    complaint += piece;
  });
  act(child);
  const [status] = await once(child, "close");
  return { status, complaint };
}

test("a reader that leaves early, such as head, gets no error", async () => {
  for (const words of [[], ["share-berries", "--help"], ["mcp", "--help"]]) {
    const gone = await talkTo(door(shared, ...words), ({ stdout }) => stdout.destroy());
    assert.deepEqual(gone, { status: 0, complaint: "" }, words.join(" "));
  }
  const unread = await talkTo(door(shared, "nothing-like-it"), ({ stderr }) => stderr.destroy());
  assert.equal(unread.status, 2);
});

test("a tool whose listener left still finishes its work and cleans up", async () => {
  const root = newToolThatWaitsForListener("listener-left", ripened);
  const cleaned = join(root, "cleaned.json");
  writeFileSync(
    join(root, "experiments/berries/watch-bush.ts"),
    `import { writeFileSync } from "node:fs";
    import { setTimeout as pause } from "node:timers/promises";
    export async function run(_given, { tell }) {
      let told = 0;
      try {
        for (; told < 4; told += 1) {
          tell(${JSON.stringify(ripened)});
          await pause(200);
        }
        return { format: "basket", version: 1, berries: [] };
      } finally {
        writeFileSync(${JSON.stringify(cleaned)}, String(told));
      }
    }`,
  );
  const heard = await talkTo(door(root, "watch-bush", "--json"), ({ stdout }) => {
    stdout.once("data", () => stdout.destroy());
  });
  assert.deepEqual(heard, { status: 0, complaint: "" });
  assert.equal(readFileSync(cleaned, "utf8"), "4");
});

test("packages that are missing, also after an install that broke off, are named with a command to paste", () => {
  const home = join(scratch, "fresh clone");
  const toolbox = join(home, "tools/command-runner");
  cpSync(join(here, ".."), toolbox, {
    recursive: true,
    filter: (path) => basename(path) !== "node_modules",
  });
  writeFileSync(join(home, "package.json"), "{}");
  const words = [join(toolbox, "commands/toolbox.ts"), "--root", shared];
  const sentence = `The packages of the toolbox are missing. Run: npm ci --prefix "${home}"\n`;
  const start = () => {
    const { status, stderr } = spawnSync(process.execPath, words, { encoding: "utf8", env });
    return { status, stderr };
  };
  assert.deepEqual(start(), { status: 3, stderr: sentence });
  mkdirSync(join(home, "node_modules"));
  assert.deepEqual(start(), { status: 3, stderr: sentence });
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
  const words = ["pick-blue", "--basket", basket, "--json"];
  assert.deepEqual(countsIn(JSON.parse(shell(root, ...words).stdout)), [4]);
  writeFileSync(join(home, "pick-berries.tool.json"), JSON.stringify({ ...card, writes: "jam/1" }));
  const { status, stderr } = shell(root, ...words);
  assert.equal(status, 2);
  assert.match(stderr, /no tool called pick-berries\.\nLeft out .+: No contract describes jam\/1/);
});

test("a tool only for a shell is listed and works there, and is not offered over MCP", async () => {
  const root = newRepository("whole-tool");
  const card = join(root, "experiments/berries/pick-berries.tool.json");
  const described = JSON.parse(readFileSync(card, "utf8"));
  writeFileSync(card, JSON.stringify({ ...described, shellOnly: true }));
  assert.match(shell(root).stdout, /^pick-berries /m);
  const words = ["pick-berries", "--basket", basket, "--color", "red", "--json"];
  assert.deepEqual(countsIn(JSON.parse(shell(root, ...words).stdout)), [7]);
  await overMcp(root, async (client) => {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map(({ name }) => name),
      ["share-berries"],
    );
    await assert.rejects(
      client.callTool({ name: "pick-berries", arguments: { basket, color: "red" } }),
      /pick-berries/,
    );
  });
});

function addProgram(
  root: string,
  name: string,
  { start, code = "" }: { start: unknown; code?: string },
) {
  const home = join(root, "tools", name);
  mkdirSync(join(home, "commands"), { recursive: true });
  const card = { summary: `Cook ${name}`, prevents: ["Burnt fruit."], start };
  writeFileSync(join(home, "module.json"), JSON.stringify(card));
  writeFileSync(join(home, "commands/cook.mjs"), code);
  return home;
}
const startCook = [process.execPath, "commands/cook.mjs", "commands"];

test("a program of a capability gets its words as they are, and its exit code comes back", async () => {
  const root = newRepository("program");
  const code = `console.log(JSON.stringify([process.cwd(), ...process.argv.slice(1)]));
    process.exitCode = 7;`;
  const home = addProgram(root, "jam", { start: startCook, code });
  assert.match(shell(root).stdout, /^jam +Cook jam$/m);
  const { stdout, status } = shell(root, "jam", "--help", "a b", "commands/pot", "--json");
  const words = ["commands", "--help", "a b", "commands/pot", "--json"];
  assert.deepEqual(JSON.parse(stdout), [process.cwd(), join(home, "commands/cook.mjs"), ...words]);
  assert.equal(status, 7);
  await overMcp(root, async (client) => {
    const { tools } = await client.listTools();
    assert.ok(!tools.some(({ name }) => name === "jam"));
  });
});

test("a program that cannot be started is named, and the others still work", async () => {
  const root = newRepository("broken-programs");
  addProgram(root, "jam", { start: startCook });
  addProgram(root, "missing", { start: ["no-such-program-anywhere"] });
  addProgram(root, "empty", { start: [] });
  addProgram(root, "sentence", { start: "node commands/cook.mjs" });
  addProgram(root, "share-berries", { start: startCook });
  addProgram(root, "mcp", { start: startCook });
  writeFileSync(join(addProgram(root, "torn", { start: startCook }), "module.json"), "{");
  const { tools, programs, problems } = await openToolbox(root);
  assert.deepEqual([...tools.keys()], ["pick-berries", "share-berries"]);
  assert.deepEqual([...programs.keys()], ["jam", "missing"]);
  for (const [name, reason] of [
    ["empty", /\/start must NOT have fewer than 1 items/],
    ["sentence", /\/start must be array/],
    ["share-berries", /Another tool is already called share-berries/],
    ["mcp", /Give the tool another name/],
    ["torn", /JSON/],
  ] as const) {
    const about = problems.find((line) => line.includes(`/${name}/module.json: `));
    assert.match(about ?? "", reason);
  }
  assert.equal(problems.length, 5);
  assert.equal(shell(root, "jam").status, 0);
  const missing = shell(root, "missing");
  assert.equal(missing.status, 3);
  assert.match(missing.stderr, /Could not start missing\. .*no-such-program-anywhere/);
});

const isRunning = (id: number): boolean => {
  try {
    return process.kill(id, 0);
  } catch {
    return false;
  }
};

async function staysRunning(id: number): Promise<boolean> {
  const patience = AbortSignal.timeout(2000);
  while (isRunning(id) && !patience.aborted) {
    await pause(20);
  }
  return isRunning(id);
}

const openInTerminal =
  "import os, pty, sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:])))";
const doors = {
  alone: (words: string[]) =>
    spawn(process.execPath, words, { env, stdio: ["pipe", "pipe", "inherit"] }),
  "in a group": (words: string[]) =>
    spawn(process.execPath, words, { env, stdio: ["pipe", "pipe", "inherit"], detached: true }),
  "in a terminal": (words: string[]) => {
    return spawn("python3", ["-Ic", openInTerminal, process.execPath, ...words], {
      env,
      stdio: ["pipe", "pipe", "inherit"],
    });
  },
};
const onLinux = {
  skip:
    process.platform !== "linux" && "Only Linux has this /proc, and Windows has no such terminal",
};

interface Started {
  readonly door: ReturnType<(typeof doors)["alone"]>;
  readonly toolbox: number;
  readonly program: number;
  readonly helper: number;
}

async function tryProgram(
  code: string,
  { through = "alone" }: { through?: keyof typeof doors },
  act: (started: Started) => unknown,
) {
  const root = mkdtempSync(join(scratch, "program-"));
  const waiting = `import { spawn } from "node:child_process";
    const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    console.log(["started", process.ppid, process.pid, helper.pid].join(" "));
    setInterval(() => {}, 1000);`;
  addProgram(root, "jam", { start: startCook, code: `${code}\n${waiting}` });
  const opened = doors[through](door(root, "jam"));
  let said = "";
  const closed = once(opened, "close");
  const started = Promise.withResolvers<number[]>();
  opened.stdout.setEncoding("utf8").on("data", (text) => {
    said += text;
    const ids = /started (\d+) (\d+) (\d+)\r?\n/.exec(said);
    if (ids) {
      started.resolve(ids.slice(1).map(Number));
    }
  });
  const [toolbox = 0, program = 0, helper = 0] = await Promise.race([
    started.promise,
    closed.then(() => assert.fail(`The program did not start: ${said}`)),
  ]);
  try {
    await act({ door: opened, toolbox, program, helper });
    const [status] = await Promise.race([closed, pause(10_000, ["it still runs"], { ref: false })]);
    const left = { program: await staysRunning(program), helper: await staysRunning(helper) };
    return { status, heard: said.match(/clean\w*/g), left };
  } finally {
    for (const id of [toolbox, program, helper].filter(isRunning)) {
      process.kill(id, "SIGKILL");
    }
  }
}
const nothing = { program: false, helper: false };

const cleaningUpAfter = (signal: NodeJS.Signals): string => `process.on("${signal}", () => {
  console.log("cleaning");
  setTimeout(() => { console.log("clean"); process.exit(5); }, 400);
});`;
const heardOnce = { status: 5, heard: ["cleaning", "clean"], left: nothing };

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"] as const) {
  const code = cleaningUpAfter(signal);
  for (const through of ["alone", "in a terminal"] as const) {
    const options = through === "alone" ? {} : onLinux;
    test(`a program hears a ${signal} that only the toolbox got, ${through}`, options, async () => {
      const send = ({ toolbox }: Started) => process.kill(toolbox, signal);
      assert.deepEqual(await tryProgram(code, { through }, send), heardOnce);
    });
  }

  test(`a program hears a ${signal} to the whole group of the toolbox once`, async () => {
    const send = async ({ toolbox }: Started) => {
      process.kill(toolbox, "SIGSTOP");
      process.kill(-toolbox, signal);
      await pause(100);
      process.kill(toolbox, "SIGCONT");
    };
    assert.deepEqual(await tryProgram(code, { through: "in a group" }, send), heardOnce);
  });
}

test("a program hears Ctrl+C in a terminal once", onLinux, async () => {
  const press = ({ door }: Started) => door.stdin.write("\x03");
  const code = cleaningUpAfter("SIGINT");
  assert.deepEqual(await tryProgram(code, { through: "in a terminal" }, press), heardOnce);
});

test("a program hears that its terminal has another size", async () => {
  const send = ({ toolbox }: Started) => process.kill(toolbox, "SIGWINCH");
  const { heard } = await tryProgram(cleaningUpAfter("SIGWINCH"), {}, send);
  assert.deepEqual(heard, heardOnce.heard);
});

test("a program stops and goes on together with the toolbox", onLinux, async () => {
  const seen: string[] = [];
  const stateOf = (id: number) => /\) (\w)/.exec(readFileSync(`/proc/${id}/stat`, "utf8"))?.[1];
  await tryProgram("", {}, async ({ toolbox, program, helper }) => {
    const ids = [toolbox, program, helper];
    const waitUntil = async (isStopped: boolean) => {
      const patience = AbortSignal.timeout(5000);
      while (!patience.aborted && ids.some((id) => (stateOf(id) === "T") !== isStopped)) {
        await pause(20);
      }
      seen.push(ids.map((id) => (stateOf(id) === "T" ? "stopped" : "going")).join(" "));
    };
    process.kill(toolbox, "SIGTSTP");
    await waitUntil(true);
    process.kill(toolbox, "SIGCONT");
    await waitUntil(false);
    process.kill(toolbox, "SIGTERM");
  });
  assert.deepEqual(seen, ["stopped stopped stopped", "going going going"]);
});

test("a program that a signal ended gives the exit code that a shell would give", async () => {
  const send = ({ toolbox }: Started) => process.kill(toolbox, "SIGTERM");
  assert.deepEqual(await tryProgram("", {}, send), { status: 143, heard: null, left: nothing });
});

test("what a program left running ends after it", async () => {
  const code = 'process.on("SIGUSR2", () => process.exit(4));';
  const send = ({ program }: Started) => process.kill(program, "SIGUSR2");
  assert.deepEqual(await tryProgram(code, {}, send), { status: 4, heard: null, left: nothing });
});

test("a program does not outlive a toolbox that was killed, also when it does not listen", async () => {
  for (const code of ["", 'process.on("SIGTERM", () => {});']) {
    const send = ({ toolbox }: Started) => process.kill(toolbox, "SIGKILL");
    assert.deepEqual((await tryProgram(code, {}, send)).left, nothing);
  }
});

async function carryOutEvent(format: string) {
  const root = newRepository(`event-${format}`);
  const home = join(root, "experiments/berries");
  const card = {
    summary: "Say what was seen",
    input: { type: "object", properties: {} },
    writes: "tool-event/1",
  };
  const event = JSON.stringify({ ...ripened, format });
  writeFileSync(join(home, "see-bush.tool.json"), JSON.stringify(card));
  writeFileSync(
    join(home, "see-bush.ts"),
    `export async function run(_given, { tell }) {
      tell(${event});
      return ${event};
    }`,
  );
  const heard: unknown[] = [];
  const { carryOut } = await openToolbox(root);
  const { answer } = await carryOut("see-bush", {}, (told) => heard.push(told));
  return { heard, answer };
}

test("an event of before is told and answered under the name of today", async () => {
  const before = await carryOutEvent("news");
  assert.deepEqual(before, await carryOutEvent("tool-event"));
  assert.deepEqual(before.heard, [{ ...ripened, format: "tool-event" }]);
});

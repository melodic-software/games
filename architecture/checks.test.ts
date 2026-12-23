import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after, before } from "node:test";

import { checkCopies } from "./checks/copies.ts";
import { checkProjects } from "./checks/projects.ts";
import { whatIsPersonal } from "./checks/publishing.ts";
import { checkSecrets } from "./checks/secrets.ts";
import { generate } from "./generate.ts";
import { inspect } from "./inspect.ts";
import { makeGame } from "./make-game.ts";
import { Report } from "./report.ts";
import { house, openRepository, readText } from "./repository.ts";
import { askGit, isOnThisComputer, run } from "./run.ts";

const scratch = join(house, ".work");
mkdirSync(scratch, { recursive: true });
const workshop = mkdtempSync(join(scratch, "checks-"));
const good = join(workshop, "good");
/** Outside this repository, as a private one is. */
const elsewhere = mkdtempSync(join(tmpdir(), "private-game-"));
let count = 0;

const picture = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const experiment = {
  question: "Is it fun?",
  measure: "Second runs",
  stopRule: "One hour",
};
const ending = {
  kind: "thrown away",
  verdict: "no",
  lesson: "Too slow",
  lastCommit: "0123abc",
};

type Content = string | Buffer | object;

function put(root: string, path: string, content: Content): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  const isReady = typeof content === "string" || Buffer.isBuffer(content);
  writeFileSync(join(root, path), isReady ? content : `${JSON.stringify(content, null, 2)}\n`);
}

const change = (root: string, path: string, edit: (text: string) => string): void =>
  put(root, path, edit(readText(root, path)));

const merge = (root: string, path: string, more: object): void =>
  put(root, path, { ...JSON.parse(readText(root, path)), ...more });

function addTool(root: string, name: string): void {
  const folder = `capabilities/${name}`;
  put(root, `${folder}/capability.json`, {
    summary: "Counts",
    useWhen: ["You count"],
    pieces: { typescript: { test: ["node", "--test"] } },
  });
  put(root, `${folder}/contract/count.schema.json`, {
    type: "object",
    required: ["count"],
  });
  put(root, `${folder}/contract/count.example.json`, { count: 3 });
  put(root, `${folder}/typescript/package.json`, {
    name: `@melodic-software/${name}`,
    exports: "./index.ts",
  });
  put(
    root,
    `${folder}/typescript/index.ts`,
    "export const next = (count: number): number => count + 1;\n",
  );
  put(
    root,
    `${folder}/typescript/count.test.ts`,
    'test("It lost count.", () => read("../contract/count.example.json"));\n',
  );
}

/** What npm install would write down. */
function lock(root: string): void {
  const packages = openRepository(root).packages.flatMap(({ folder, name, manifest }) => [
    [folder, manifest],
    [`node_modules/${name}`, { resolved: folder, link: true }],
  ]);
  put(root, "package-lock.json", { packages: Object.fromEntries(packages) });
}

function commit(root: string): void {
  askGit(root, "add", "--all");
  const author = ["-c", "user.name=Ada", "-c", "user.email=ada@example.com"];
  const quietly = ["--quiet", "--no-verify", "--no-gpg-sign"];
  askGit(root, ...author, "commit", ...quietly, "--message", "feat: try");
}

before(async () => {
  mkdirSync(good);
  askGit(good, "init", "--quiet");
  makeGame(good, {
    folder: "games/kites",
    engine: "browser",
    mayBeSold: false,
  });
  makeGame(good, { folder: "games/lamps", engine: "godot", mayBeSold: false });
  makeGame(good, {
    folder: "games/orchard",
    engine: "unity",
    mayBeSold: false,
  });
  makeGame(good, { folder: "games/tides", engine: "unreal", mayBeSold: false });
  makeGame(good, {
    folder: "experiments/boats",
    engine: "browser",
    mayBeSold: false,
    experiment,
  });
  addTool(good, "counting");
  await generate(good);
  lock(good);
});

after(() => {
  rmSync(workshop, { recursive: true, force: true });
  rmSync(elsewhere, { recursive: true, force: true });
});

async function inspectAfter(
  spoil: (root: string) => void | Promise<void>,
  parent = workshop,
): Promise<string> {
  count += 1;
  const root = join(parent, `case-${count}`);
  cpSync(good, root, { recursive: true });
  await spoil(root);
  const report = new Report();
  await inspect(root, report);
  return report.problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
}

type Spoil = Parameters<typeof inspectAfter>[0];
const refuses = (name: string, message: RegExp, spoil: Spoil): void => {
  test(name, async () => assert.match(await inspectAfter(spoil), message));
};

const accepts = (name: string, change: (root: string) => void, parent = workshop): void => {
  test(name, async () => {
    const problems = await inspectAfter(async (root) => {
      change(root);
      await generate(root);
      lock(root);
    }, parent);
    assert.equal(problems, "");
  });
};

accepts("a repository with four engines, an experiment and a tool is good", () => {});

refuses("a new top folder", /helpers\/ is not a folder this repository knows/, (root) =>
  put(root, "helpers/a.ts", ""),
);
refuses("a game with no game.json", /games\/new\/ has no game\.json/, (root) =>
  put(root, "games/new/main.ts", ""),
);
refuses("a loose file between games", /games\/notes\.txt belongs to no folder/, (root) =>
  put(root, "games/notes.txt", ""),
);
refuses("a tool with a name that hides two jobs", /"utils" in its name/, (root) =>
  put(root, "capabilities/counting/typescript/utils.ts", ""),
);
refuses("a game with a name that hides two ideas", /rock-and-roll has "and" in its name/, (root) =>
  cpSync(join(root, "games/kites"), join(root, "games/rock-and-roll"), { recursive: true }),
);
accepts("names inside a game, which are its own business", (root) => {
  put(root, "games/lamps/addons/gut/utils.gd", "extends Node\n");
  put(root, "games/lamps/addons/gut/LICENSE.md", "MIT\n");
  put(root, "games/lamps/words/salt-and-pepper.txt", "Hello\n");
});
refuses("private notes at the top", /brief\.txt lies loose at the top/, (root) =>
  put(root, "brief.txt", "Call Ada"),
);
accepts("the files that every repository has at its top", (root) => {
  put(root, "LICENSE", "All of it\n");
  put(root, "SECURITY.md", "# Security\n");
  put(root, "biome.json", {});
});
refuses("a project hidden outside games/", /is part of a game that lies outside games\//, (root) =>
  put(root, "docs/harbor/project.godot", "config_version=5\n"),
);
refuses(
  "a game.json hidden outside games/",
  /docs\/demo\/games\/demo\/game\.json is part/,
  (root) => put(root, "docs/demo/games/demo/game.json", { mayBeSold: true }),
);
refuses("two names that differ only in capitals", /only in capital letters/, (root) => {
  put(root, "games/kites/Wind.ts", "");
  put(root, "games/kites/wind.ts", "");
});
refuses("a link to somewhere else", /is a link or another repository/, (root) =>
  symlinkSync("../lamps", join(root, "games/kites/lamps")),
);
refuses("a broken game.json", /games\/kites\/game\.json is not valid JSON/, (root) =>
  put(root, "games/kites/game.json", "{"),
);
refuses("a game.json that forgets something", /needs "summary"\. What the player does/, (root) =>
  merge(root, "games/kites/game.json", { summary: undefined }),
);
refuses("a misspelled field", /has a field nobody reads: "engin"/, (root) =>
  merge(root, "games/kites/game.json", { engin: "browser" }),
);
refuses("a kind of place that does not exist", /must be one of: browser, download, store/, (root) =>
  merge(root, "games/kites/game.json", { places: [{ kind: "steam" }] }),
);

refuses(
  "an unknown engine",
  /names an engine nobody has added: "cryengine"\. Known: .*godot/,
  (root) => merge(root, "games/kites/game.json", { engine: "cryengine" }),
);
refuses(
  "a missing project file",
  /games\/lamps has no project\.godot, and a Godot game cannot be opened without it/,
  (root) => rmSync(join(root, "games/lamps/project.godot")),
);
refuses("a broken project file", /project\.godot is broken/, (root) =>
  put(root, "games/lamps/project.godot", "config_version=5\n"),
);
refuses("a project file cut in half", /tides\.uproject is broken/i, (root) =>
  change(root, "games/tides/Tides.uproject", (text) => text.replace("}", "")),
);
refuses(
  "an engine version that disagrees",
  /says engine version 4\.7\.stable, but .* says 4\.8/,
  (root) => merge(root, "games/lamps/game.json", { engineVersion: "4.7.stable" }),
);
refuses(
  "an engine hidden in a game of another engine",
  /is a Godot project, but game\.json says "browser"/,
  (root) => put(root, "games/kites/inner/project.godot", "x"),
);
refuses(
  "an engine in an experiment without game.json",
  /is a Unity project, but there is no game\.json/,
  (root) => {
    rmSync(join(root, "experiments/boats/game.json"));
    put(root, "experiments/boats/ProjectSettings/ProjectVersion.txt", "x");
  },
);
refuses(
  "Unity leftovers",
  /games\/orchard\/Library\/ holds 1 files that Unity makes again/,
  (root) => {
    put(root, "games/orchard/Library/cache.txt", "x");
    askGit(root, "add", "--force", "games/orchard/Library/cache.txt");
  },
);
refuses("Unreal leftovers", /games\/tides\/DerivedDataCache\/ holds 1 files/, (root) => {
  put(root, "games/tides/DerivedDataCache/a.txt", "x");
  askGit(root, "add", "--force", "games/tides/DerivedDataCache/a.txt");
});
accepts("a game without an engine", (root) =>
  put(root, "games/sparks/game.json", {
    title: "Sparks",
    summary: "Catch them",
    engine: "none",
    start: ["cargo", "run"],
    places: [{ kind: "download" }],
    mayBeSold: false,
  }),
);
accepts("a page with no build step, and its script tag the other way round", (root) => {
  rmSync(join(root, "games/kites/package.json"));
  merge(root, "games/kites/game.json", { start: ["npx", "vite"], test: undefined });
  put(root, "games/kites/index.html", '<script src="./main.js" type="module"></script>\n');
});
refuses(
  "an ignore list that lost its lines",
  /games\/lamps\/\.gitignore does not keep out what Godot makes again: \.godot\//,
  (root) => put(root, "games/lamps/.gitignore", ""),
);

const rules = "games/kites/play/play.rules.ts";
const addRule = (line: string) => (root: string) =>
  change(root, rules, (text) => `${text}${line}\n`);
for (const [name, line] of Object.entries({
  "Math.random": "export const luck = Math.random();",
  "random through brackets": 'export const luck = Math["random"]();',
  "random under another name": "const { random } = Math;",
  "random from crypto": "export const luck = crypto.getRandomValues(new Uint8Array(1));",
  "sin, which browsers disagree about": "export const wave = Math.sin(1);",
  "a clock": "export const now = Date.now();",
  "a clock through a side door": "export const now = self.Date.now();",
  "the language of the computer": "export const shown = (1.5).toLocaleString();",
  "the page": "export const wide = window.innerWidth;",
})) {
  refuses(
    `rules that use ${name}`,
    /play\.rules\.ts:\d+ uses ".+" inside the rules of a game/,
    addRule(line),
  );
}
refuses("luck in rules written in JavaScript", /wind\.rules\.js:1 uses "Math"/, (root) =>
  put(root, "games/kites/play/wind.rules.js", "export const wind = () => Math.random();"),
);
refuses("luck in Godot rules written in C#", /uses "new Random\(\)" inside the rules/, (root) =>
  put(root, "games/lamps/play/WindRules.cs", "var luck = new Random();"),
);
refuses(
  "rules that import a picture",
  /brings "\.\/play\.picture\.ts" into the rules/,
  addRule('import "./play.picture.ts";'),
);
refuses(
  "rules that hide luck behind another file",
  /brings "\.\/luck\.ts" into the rules/,
  addRule('import { luck } from "./luck.ts";'),
);
refuses("luck in Godot rules", /play_rules\.gd:\d+ uses "randf" inside the rules/, (root) =>
  change(root, "games/lamps/play/play_rules.gd", (text) => `${text}\nvar luck := randf()\n`),
);
refuses("luck in Unity rules", /uses "Random\.value" inside the rules/, (root) =>
  put(root, "games/orchard/Assets/Tree/Rules/Tree.cs", "float luck = Random.value;"),
);
refuses("luck in Unreal rules", /uses "FMath::FRand" inside the rules/, (root) =>
  put(root, "games/tides/Source/TideRules/Tide.cpp", "float Luck = FMath::FRand();"),
);
refuses("Unreal rules that need the engine", /may depend only on Core/, (root) =>
  put(
    root,
    "games/tides/Source/TideRules/TideRules.Build.cs",
    'PublicDependencyModuleNames.AddRange(new string[] { "Core", "Engine" });',
  ),
);
accepts(
  "a comment in rules that mentions luck",
  addRule("// Never Math.random, see chance.rules.ts"),
);

refuses(
  "a game that imports another game by path",
  /reaches outside its own folder: \.\.\/\.\.\/lamps/,
  (root) => put(root, "games/kites/wind/wind.ts", 'import "../../lamps/play.ts";'),
);
refuses(
  "a game that imports another game by name",
  /uses @melodic-software\/boats, which its package\.json does not ask for/,
  (root) => put(root, "games/kites/wind.ts", 'import "@melodic-software/boats";'),
);
refuses(
  "a game that depends on another game",
  /asks for @melodic-software\/boats, which is no tool, but the game in experiments\/boats/,
  (root) =>
    merge(root, "games/kites/package.json", {
      dependencies: { "@melodic-software/boats": "*" },
    }),
);
refuses("a game that names the folder of another game", /uses games\/lamps/, (root) =>
  put(root, "games/kites/wind.ts", 'const from = "/games/lamps/art/light.svg";'),
);
refuses(
  "a game that reaches into a tool",
  /Ask for the tool by its name in package\.json, such as "@melodic-software\/counting"/,
  (root) =>
    put(root, "games/kites/wind.ts", 'import "../../capabilities/counting/typescript/index.ts";'),
);
refuses(
  "a game that uses a package only its neighbor asked for",
  /wind\.ts:1 uses nanoid, which its package\.json does not ask for/,
  (root) => put(root, "games/kites/wind.ts", 'import { nanoid } from "nanoid";\n'),
);
refuses("a game that was never installed", /does not match package-lock\.json/, (root) =>
  merge(root, "games/kites/package.json", { devDependencies: { vite: "9.9.9" } }),
);
refuses("two packages with one name", /has the name @melodic-software\/boats, and so has/, (root) =>
  merge(root, "games/kites/package.json", { name: "@melodic-software/boats" }),
);
refuses("a program that runs on every install", /runs a program on the computer of/, (root) =>
  merge(root, "games/kites/package.json", { scripts: { postinstall: "node wind.ts" } }),
);
accepts("a game that asks for a tool by name", (root) => {
  merge(root, "games/kites/package.json", {
    dependencies: { "@melodic-software/counting": "*" },
  });
  put(root, "games/kites/wind.ts", 'import { next } from "@melodic-software/counting";\n');
});

const tool = "capabilities/counting";
refuses(
  "a tool that names an engine",
  /index\.ts:1 is shared by every engine, but names one: Godot/,
  (root) => put(root, `${tool}/typescript/index.ts`, "// Godot counts from 0\n"),
);
refuses("a tool with an engine inside a longer name", /names one: Unity/, (root) =>
  put(root, `${tool}/typescript/next.ts`, "export const isUnity = false;"),
);
refuses("a tool with an engine in small letters", /names one: Godot/, (root) =>
  put(root, `${tool}/typescript/next.ts`, "export const godotPath = 1;"),
);
accepts("a tool that uses an everyday word", (root) =>
  put(
    root,
    `${tool}/typescript/next.ts`,
    "// Unreal numbers bring no unity to a community\nexport const next = 1;\n".replace(
      "Unreal",
      "Strange",
    ),
  ),
);
refuses("a tool that treats one engine differently", /names one: Unity/, (root) =>
  put(root, `${tool}/command/run.ts`, 'if (engine === "unity") {}'),
);
refuses(
  "a format that names an engine",
  /count\.schema\.json:\d+ is shared by every engine, but names one: Unreal/,
  (root) =>
    merge(root, `${tool}/contract/count.schema.json`, {
      description: "As in Unreal",
    }),
);
refuses("a tool with a piece nobody tests", /csharp is not named in .*capability\.json/, (root) =>
  put(root, `${tool}/csharp/Count.cs`, "class Count {}"),
);
refuses("a tool that names a piece it lost", /names a piece that is not here: "shaders"/, (root) =>
  merge(root, `${tool}/capability.json`, { pieces: { shaders: { notTested: "None" } } }),
);
accepts("a tool in a language nobody thought of", (root) => {
  merge(root, `${tool}/capability.json`, {
    pieces: { typescript: { test: ["node", "--test"] }, csharp: { test: ["dotnet", "test"] } },
  });
  put(root, `${tool}/csharp/CountTest.cs`, '// Reads "../contract/count.example.json"\n');
});
refuses("a tool that forgets its examples", /never reads the examples in/, (root) =>
  rmSync(join(root, `${tool}/typescript/count.test.ts`)),
);
refuses(
  "a tool that knows one game",
  /index\.ts:1 is shared, but knows one game: games\/kites/,
  (root) => put(root, `${tool}/typescript/index.ts`, 'export const isWindy = game === "kites";\n'),
);
refuses("an example that breaks its own format", /count\.example\.json It needs "count"/, (root) =>
  put(root, `${tool}/contract/count.example.json`, {}),
);
refuses("a format without an example", /has no example/, (root) =>
  rmSync(join(root, `${tool}/contract/count.example.json`)),
);
refuses("tools that need each other", /needs itself: counting -> timing -> counting/, (root) => {
  addTool(root, "timing");
  merge(root, "capabilities/timing/typescript/package.json", {
    dependencies: { "@melodic-software/counting": "*" },
  });
  merge(root, `${tool}/typescript/package.json`, {
    dependencies: { "@melodic-software/timing": "*" },
  });
});

const usesType = (root: string): void => {
  put(root, `${tool}/contract/count.schema.json`, {
    title: "Count",
    type: "object",
    required: ["count"],
    properties: { count: { type: "number", description: "How many there are." } },
  });
  put(
    root,
    `${tool}/typescript/index.ts`,
    'import type { Count } from "./generated/count.ts";\n\nexport const next = ({ count }: Count): number => count + 1;\n',
  );
};
const madeType = `${tool}/typescript/generated/count.ts`;
test("a type is made from the format that a tool imports it from", async () => {
  await inspectAfter(async (root) => {
    usesType(root);
    await generate(root);
    assert.match(readText(root, madeType), /How many there are\.[\s\S]*count: number;/);
  });
});
test("the helper types of a format are exported only when somebody imports them", async () => {
  await inspectAfter(async (root) => {
    usesType(root);
    put(root, `${tool}/contract/count.schema.json`, {
      title: "Count",
      type: "object",
      required: ["count"],
      properties: { count: { $ref: "#/$defs/amount" }, last: { $ref: "#/$defs/moment" } },
      $defs: { amount: { type: "number" }, moment: { type: "string" } },
    });
    put(
      root,
      `${tool}/typescript/last.ts`,
      'import { type Count as Counted, type Moment } from "./generated/count.ts";\n\nexport const last = (counted: Counted): Moment | undefined => counted.last;\n',
    );
    await generate(root);
    const made = readText(root, madeType);
    assert.match(made, /^export interface Count /m);
    assert.match(made, /^export type Moment /m);
    assert.match(made, /^type Amount /m);
  });
});
accepts("a tool with a type made from its format", usesType);
refuses("a type that was never made", /generated\/count\.ts does not match what it is/, usesType);
refuses(
  "a type that is older than its format",
  /generated\/count\.ts does not match/,
  async (root) => {
    usesType(root);
    await generate(root);
    change(root, `${tool}/contract/count.schema.json`, (text) => text.replace("many", "few"));
  },
);
refuses(
  "a type that nobody imports any more",
  /generated\/count\.ts is made from/,
  async (root) => {
    usesType(root);
    await generate(root);
    put(root, `${tool}/typescript/index.ts`, "export const next = 1;\n");
  },
);

const record = "experiments/boats/experiment.json";
refuses(
  "an ending nobody knows",
  /must be one of: answered, kept as a tool, became a game, thrown away/,
  (root) => merge(root, record, { ending: { ...ending, kind: "failed" } }),
);
refuses("an ending without a lesson", /"ending" needs "lesson"/, (root) =>
  merge(root, record, { ending: { ...ending, lesson: undefined } }),
);
refuses(
  "a thrown away experiment that is still here",
  /ended as "thrown away", but \d+ of its files are still here/,
  (root) => merge(root, record, { ending }),
);
refuses(
  "a tool that never arrived",
  /says it moved to capabilities\/wind, which does not exist/,
  (root) =>
    merge(root, record, {
      ending: {
        ...ending,
        kind: "kept as a tool",
        movedTo: "capabilities/wind",
      },
    }),
);
refuses("a game that moved without an address", /does not say where it lives now/, (root) =>
  merge(root, record, { ending: { ...ending, kind: "became a game" } }),
);
const closeAs = (more: object) => (root: string) => {
  rmSync(join(root, "experiments/boats"), { recursive: true });
  put(root, record, {
    ...experiment,
    ending: { ...ending, ...more },
  });
};
accepts("an experiment that is thrown away", closeAs({}));
accepts(
  "an experiment that was kept as a tool",
  closeAs({ kind: "kept as a tool", movedTo: tool }),
);
accepts(
  "an experiment that became a game",
  closeAs({ kind: "became a game", movedTo: "games/kites" }),
);
accepts(
  "an experiment that became a private game",
  closeAs({ kind: "became a game", movedTo: "a private repository" }),
);
accepts("an answered experiment that is kept to look at", (root) =>
  merge(root, record, {
    ending: { kind: "answered", verdict: "yes", lesson: "Wind helps" },
  }),
);

const light = "games/kites/art/light.svg";
refuses("a picture without a record", /does not say who made it, from what/, (root) =>
  put(root, "games/kites/art/kite.png", picture),
);
refuses("a kind of file nobody thought of", /art\/kite\.strange does not say who made it/, (root) =>
  put(root, "games/kites/art/kite.strange", Buffer.from([1, 0, 2])),
);
refuses(
  "a picture changed after its record",
  /light\.svg has changed since its record was written/,
  (root) => change(root, light, (text) => text.replace("20", "21")),
);
refuses("a missing picture", /uses \.\/art\/kite\.png, which is not here/, (root) =>
  put(root, "games/kites/wind.ts", 'const kite = "./art/kite.png";'),
);
refuses(
  "a picture named in the wrong capitals",
  /uses \.\/art\/Light\.svg, which is not here/,
  (root) => put(root, "games/kites/wind.ts", 'const light = "./art/Light.svg";'),
);
refuses("a record without a picture", /describes a file that is gone/, (root) =>
  rmSync(join(root, light)),
);
refuses(
  "a record that leaves out who made it",
  /does not say who made it, or who owns it/,
  (root) =>
    change(root, `${light}.license`, (text) => text.replace(/^SPDX-FileCopyrightText.*\n/, "")),
);
refuses(
  "a license that forbids passing it on",
  /has the license "LicenseRef-Fab-Standard", which is not on the list/,
  (root) =>
    change(root, `${light}.license`, (text) =>
      text.replace("LicenseRef-Not-Chosen", "LicenseRef-Fab-Standard"),
    ),
);
refuses(
  "a web page saved as a picture",
  /is named \.png, but holds text: a failed download/,
  (root) => put(root, "games/kites/art/kite.png", "<html>"),
);
refuses("a record that says next to nothing", /does not say who made it, or who owns it/, (root) =>
  change(root, `${light}.license`, (text) => text.replace(/Text: .*/, "Text: x")),
);
refuses("movement without a record", /run\.bvh does not say who made it/, (root) =>
  put(root, "games/kites/art/run.bvh", "HIERARCHY\n"),
);
refuses("a photo that says where it was taken", /says where it was taken/, (root) =>
  put(
    root,
    "games/kites/art/beach.jpg",
    Buffer.from("ffd8ffe100404578696600004d4d002a8825000400000001", "hex"),
  ),
);
refuses("a film that says where it was taken", /says where it was taken/, (root) =>
  put(
    root,
    "games/kites/art/beach.mp4",
    Buffer.from("\0\0\0\u0018ftypisom\xa9xyz\0\u0012\u0015\xc7+12.3456-012.3456/", "latin1"),
  ),
);
test("the letters that announce such a place can turn up by chance", () => {
  assert.equal(whatIsPersonal("red.png", "\0\xa9xyz\u0001\u0002\u0003\u0004"), undefined);
});
refuses("a file that is too large", /is 11\.0 MB, and the limit is 10 MB/, (root) =>
  put(root, "games/kites/art/kite.png", Buffer.alloc(11_000_000)),
);
refuses("a broken model", /flag\.glb is a broken model/, (root) =>
  put(root, "games/kites/art/flag.glb", Buffer.from("glTF\u0002\0\0\0\u0014\0\0\0", "latin1")),
);
refuses("a model that lost a part", /flag\.gltf is a broken model: .*flag\.bin/, (root) =>
  put(root, "games/kites/art/flag.gltf", {
    asset: { version: "2.0" },
    buffers: [{ uri: "flag.bin", byteLength: 42 }],
  }),
);

refuses("a store's kit", /steam_api64\.dll looks like a store's kit/, (root) =>
  put(root, "games/tides/ThirdParty/steam_api64.dll", picture),
);
refuses("a store's kit under another name", /online\.h looks like a store's kit: it says/, (root) =>
  put(
    root,
    "games/tides/ThirdParty/online.h",
    `// Copyright ${["Valve", "Corporation, All rights reserved"].join(" ")}\n`,
  ),
);
refuses("a store's kit in a hidden folder", /steam_api\.h looks like a store's kit/, (root) =>
  put(root, "docs/.vendor/steam_api.h", "x"),
);
refuses("settings in a hidden folder", /\.env looks like a file of sign-ins/, (root) =>
  put(root, ".github/.env", "NAME=1"),
);
refuses("code from others without a license", /tween\.js was written by somebody else/, (root) =>
  put(root, "games/kites/vendor/tween.js", "export const tween = 1;\n"),
);
accepts("code from others with its license", (root) => {
  put(root, "games/kites/vendor/tween/tween.js", "export const tween = 1;\n");
  put(root, "games/kites/vendor/tween/LICENSE", "MIT\n");
});
refuses("code that may not be passed on", /it says "do not/, (root) =>
  put(root, "games/kites/tween.ts", `// ${["Do not", "redistribute"].join(" ")}\n`),
);
refuses("something bought for Unity", /bought in the engine's store: it says/, (root) =>
  put(root, "games/orchard/Assets/Town.cs.meta", ["AssetOrigin", "productId", "1"].join(":\n")),
);
refuses("the source of an engine", /Actor\.cpp looks like the source of the engine/, (root) =>
  put(root, "games/tides/Engine/Source/Actor.cpp", "x"),
);
refuses(
  "engine source under another name",
  /mine\.cpp looks like the source of the engine: it says/,
  (root) =>
    put(
      root,
      "games/tides/Source/mine.cpp",
      `// ${["Copyright", "Epic Games, Inc. All Rights Reserved"].join(" ")}.\n`,
    ),
);
refuses("a signing key", /release\.p12 looks like a signing key/, (root) =>
  put(root, "games/kites/release.p12", picture),
);
refuses("an archive nobody can look into", /no check can look inside it/, (root) =>
  put(root, "games/kites/kit.zip", picture),
);
const personal = ["", "home", "ada", "kites"].join("/");
refuses("a path of one computer", /names a folder that exists on one computer only/, (root) =>
  put(root, "games/kites/wind.ts", `const folder = "${personal}";`),
);
refuses(
  "a path of one computer inside a binary file",
  /names a folder that exists on one computer only/,
  (root) => put(root, "games/tides/Content/kite.uasset", Buffer.from(`\0\u0001${personal}\0`)),
);
refuses(
  "a path of one computer in two-byte text",
  /names a folder that exists on one computer only/,
  (root) =>
    put(root, "games/tides/Config/Default.ini", Buffer.from(`Folder=${personal}`, "utf16le")),
);
refuses("both sides of a merge", /still holds both sides of a merge/, (root) =>
  put(root, "games/lamps/play/a.tscn", `${"<".repeat(7)} HEAD\n`),
);
refuses("a game that may be sold", /games\/kites\/game\.json may be sold one day/, (root) =>
  merge(root, "games/kites/game.json", { mayBeSold: true }),
);
accepts(
  "a game that may be sold, in a private repository",
  (root) => merge(root, "games/kites/game.json", { mayBeSold: true }),
  elsewhere,
);
refuses(
  "settings that are out of date",
  /_typos\.toml does not match what it is made from/,
  (root) => change(root, "_typos.toml", (text) => `${text}\n# Mine\n`),
);

const twoCommits = (spoil: (root: string) => void) => (root: string) => {
  spoil(root);
  commit(root);
  askGit(root, "rm", "--quiet", "--cached", "-r", ".");
  askGit(root, "clean", "--quiet", "--force", "games/kites");
  cpSync(join(good, "games/kites"), join(root, "games/kites"), { recursive: true });
  commit(root);
};
refuses(
  "a store's kit that a later commit deletes",
  /kit\.h in commit \w{8} looks like a store's kit.*Do not push/,
  twoCommits((root) => put(root, "games/kites/kit.h", ["Valve", "Confidential"].join(" "))),
);
refuses(
  "a large file that a later commit deletes",
  /film\.mp4 in commit \w{8} is 11\.0 MB/,
  twoCommits((root) => put(root, "games/kites/film.mp4", Buffer.alloc(11_000_000))),
);
refuses(
  "a game that was for sale in an older commit",
  /game\.json in commit \w{8} said that the game may be sold/,
  twoCommits((root) => merge(root, "games/kites/game.json", { mayBeSold: true })),
);

const noScanner = !isOnThisComputer("gitleaks") && "gitleaks is not on this computer";
test("a scanner that fails is not a scanner that found nothing", { skip: noScanner }, () => {
  const root = join(workshop, "broken-scanner");
  cpSync(good, root, { recursive: true });
  put(root, ".gitleaks.toml", "[broken");
  const report = new Report();
  checkSecrets(openRepository(root), report);
  assert.match(report.problems.map(({ what }) => what).join(), /because gitleaks failed/);
});
test("a secret", { skip: noScanner }, () => {
  const root = join(workshop, "secret");
  cpSync(good, root, { recursive: true });
  const token = ["ghp", "wWPw5k4aXcaT4fNP0UcnZwJUVFk6LO0pINUx"].join("_");
  put(root, "games/kites/wind.ts", `const token = "${token}";\n`);
  const report = new Report();
  checkSecrets(openRepository(root), report);
  const found = report.problems.map(({ where, what }) => `${where} ${what}`).join();
  assert.match(found, /wind\.ts:1 holds what looks like a secret/);
});

const copied = Array.from(
  { length: 40 },
  (_, step) => `export const add${step} = (a: number) => a + ${step};`,
);
function copiesAfter(spoil: (root: string) => void, spoilLater = (_root: string): void => {}) {
  count += 1;
  const root = join(workshop, `copies-${count}`);
  cpSync(good, root, { recursive: true });
  spoil(root);
  const repository = openRepository(root);
  spoilLater(root);
  const report = new Report();
  checkCopies(repository, report);
  return report.problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
}
const putCopies = (root: string, ...paths: string[]): void => {
  for (const path of paths) {
    put(root, path, `${copied.join("\n")}\n`);
  }
};
test("code that two tools hold twice", () => {
  const problems = copiesAfter((root) => {
    putCopies(root, `${tool}/typescript/add.ts`, "capabilities/timing/typescript/add.ts");
    put(root, ".jscpd.json", { ignore: ["**/*"] });
  });
  assert.match(
    problems,
    /^capabilities\/counting\/typescript\/add\.ts:1 holds the same 40 lines as capabilities\/timing\/typescript\/add\.ts:1.*Keep them in one place/,
  );
});
test("code that may be there twice, and data that looks alike", () => {
  const problems = copiesAfter((root) => {
    putCopies(
      root,
      `${tool}/typescript/add.ts`,
      `${tool}/typescript/generated/add.ts`,
      `${tool}/typescript/vendor/add.ts`,
      "architecture/engines/browser/starter/add.ts",
      "games/kites/add.ts",
      "experiments/boats/add.ts",
    );
    for (const name of ["add.tool.json", "take.tool.json", "add.example.json", "package.json"]) {
      put(root, `${tool}/command/${name}`, { ...copied });
    }
  });
  assert.equal(problems, "");
});
test("a repository without shared code has no copies of it", () => {
  const problems = copiesAfter((root) => rmSync(join(root, "capabilities"), { recursive: true }));
  assert.equal(problems, "");
});
test("a search for copies that fails is not one that found nothing", () => {
  const problems = copiesAfter(
    () => {},
    (root) => rmSync(join(root, "capabilities"), { recursive: true }),
  );
  assert.match(problems, /could not be looked for, because jscpd failed: Error: .* capabilities/);
});

refuses("a picture hidden in code", /picture, a sound or a font is hidden inside text/, (root) =>
  put(root, "games/kites/wind.ts", `const kite = "data:image/png;base64,${"iVBO".repeat(200)}";`),
);
refuses("a file of private settings", /\.env looks like a file of sign-ins/, (root) =>
  put(root, "games/kites/.env", "NAME=1"),
);
refuses(
  "a home folder written the Windows way",
  /names a folder that exists on one computer only/,
  (root) =>
    put(
      root,
      "games/kites/wind.ts",
      `const folder = String.raw\`${["", "", "wsl", "home", "ada", "kites"].join("\\")}\`;`,
    ),
);
refuses(
  "a start command that does not exist",
  /starts with "npm run fly", and its package\.json has no such script/,
  (root) => merge(root, "games/kites/game.json", { start: ["npm", "run", "fly"] }),
);

test("an engine that checks nothing and does not say so", () => {
  const repository = openRepository(good);
  const [engine] = repository.engines.values();
  assert.ok(engine);
  repository.engines.set("silent", { ...engine, open: [], notChecked: [] });
  const report = new Report();
  checkProjects(repository, report);
  assert.match(
    report.problems.map(({ what }) => what).join(),
    /opens nothing and says nothing about it/,
  );
});

test("a game without rules says that nobody can repeat its runs", async () => {
  const root = join(workshop, "no-rules");
  cpSync(good, root, { recursive: true });
  const report = new Report();
  await inspect(root, report);
  assert.match(
    JSON.stringify([...report.gaps]),
    /Whether the same run can be repeated.*games\/orchard/,
  );
});

refuses("a password in settings", /sets a password or a key/, (root) =>
  put(root, "games/kites/online.ini", ["[Login]", `Pass${"word"}=hunter2`].join("\n")),
);
refuses("a password in JSON on one line", /sets a password or a key/, (root) =>
  put(root, "docs/online.json", `{"pass${"word"}":"example123"}`),
);
accepts("settings and words that only talk about passwords", (root) => {
  put(root, "games/kites/online.ini", "bUsePassword=False\nPasswordHint=\n");
  put(root, "games/kites/words/es.json", { password: "Contraseña", secret: "behind-waterfall" });
});

refuses(
  "an asset record with a placeholder owner",
  /uses a placeholder "unknown" for who made it/,
  (root) =>
    change(root, `${light}.license`, (text) =>
      text.replace("SPDX-FileCopyrightText: Melodic Software", "SPDX-FileCopyrightText: unknown"),
    ),
);
refuses(
  "an asset record with an external URL marked as LicenseRef-Not-Chosen",
  /came from a web address, but uses LicenseRef-Not-Chosen/,
  (root) =>
    change(root, `${light}.license`, (text) =>
      text.replace(
        "madeFrom: Three circles, no other source",
        "madeFrom: https://example.com/a.svg",
      ),
    ),
);
accepts("a third-party web asset with a real redistributable license and maker", (root) =>
  change(root, `${light}.license`, (text) =>
    text
      .replace(
        "SPDX-FileCopyrightText: Melodic Software",
        "SPDX-FileCopyrightText: Open Art Studio",
      )
      .replace("SPDX-License-Identifier: LicenseRef-Not-Chosen", "SPDX-License-Identifier: CC0-1.0")
      .replace("madeFrom: Three circles, no other source", "madeFrom: https://example.com/a.svg"),
  ),
);
refuses(
  "an asset record admitting commercial-game extraction",
  /records provenance that indicates a ripped or extracted commercial asset/,
  (root) =>
    change(root, `${light}.license`, (text) =>
      text
        .replace(
          "SPDX-License-Identifier: LicenseRef-Not-Chosen",
          "SPDX-License-Identifier: CC0-1.0",
        )
        .replace(
          "madeFrom: Three circles, no other source",
          "madeFrom: ripped from a console title",
        ),
    ),
);

test("the real command ends with an error when it refuses something", async () => {
  const root = join(workshop, "refused");
  cpSync(good, root, { recursive: true });
  const command = [join(house, "architecture/check.ts"), "--files-only", "--root", root];
  assert.equal(run("node", command, { cwd: house }).status, 0);
  put(root, "brief.txt", "Call Ada");
  const { status, output } = run("node", command, { cwd: house });
  assert.match(output, /REFUSED: 1 to correct/);
  assert.equal(status, 1);
});

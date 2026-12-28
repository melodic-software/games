import assert from "node:assert/strict";
import { cpSync, lstatSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { checkCopies } from "./checks/duplicate-code.ts";
import { checkProjects } from "./checks/projects.ts";
import { whatIsPersonal } from "./checks/publishing.ts";
import { checkSecrets } from "./checks/secrets.ts";
import { makeGame } from "./create-game/make-game.ts";
import { generate } from "./generate.ts";
import { list } from "./open-projects/known-violations.ts";
import { Report } from "./report.ts";
import { house, listFiles, openRepository, type Repository, readText } from "./repository.ts";
import { askGit, isOnThisComputer, run } from "./run.ts";
import { addTool, addWholeTool, change, commit, merge, put, tryChecks } from "./try-checks.ts";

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
const picture = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

const { accepts, refuses, good, workshop, elsewhere, inspectAfter, reportAfter } = tryChecks(
  (root) => {
    makeGame(root, { folder: "games/kites", engine: "browser", mayBeSold: false });
    makeGame(root, { folder: "games/lamps", engine: "godot", mayBeSold: false });
    makeGame(root, { folder: "games/orchard", engine: "unity", mayBeSold: false });
    makeGame(root, { folder: "games/tides", engine: "unreal", mayBeSold: false });
    put(root, "experiments/boats/experiment.json", experiment);
    put(root, "experiments/boats/game.json", {
      title: "Boats",
      summary: "Float",
      engine: "none",
      start: ["node", "float.ts"],
      places: [{ kind: "download" }],
      mayBeSold: false,
    });
    put(root, "experiments/boats/float.ts", "export const afloat = true;");
    put(root, "experiments/boats/package.json", { name: "@melodic-software/boats" });
    addTool(root, "counting");
  },
);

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
refuses("a README between libraries", /libraries\/README\.md belongs to no folder/, (root) =>
  put(root, "libraries/README.md", "# Libraries\n"),
);
refuses("a tool with a name that hides two jobs", /"utils" in its name/, (root) =>
  put(root, "libraries/counting/core/utils.ts", ""),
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

const rules = "games/kites/simulation/play.logic.ts";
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
    /play\.logic\.ts:\d+ uses ".+" inside the rules of a game/,
    addRule(line),
  );
}
accepts(
  "rules that multiply whole numbers, which every browser does alike",
  addRule("const factor = 48_271; export const mixed = (seed: number) => Math.imul(seed, factor);"),
);
refuses("luck in rules written in JavaScript", /wind\.logic\.js:1 uses "Math"/, (root) =>
  put(root, "games/kites/simulation/wind.logic.js", "export const wind = () => Math.random();"),
);
refuses("luck in Godot rules written in C#", /uses "new Random\(\)" inside the rules/, (root) =>
  put(root, "games/lamps/world/WindRules.cs", "var luck = new Random();"),
);
refuses(
  "rules that import a picture",
  /brings "\.\/play\.presentation\.ts" into the rules/,
  addRule('import "./play.presentation.ts";'),
);
refuses(
  "rules that hide luck behind another file",
  /brings "\.\/luck\.ts" into the rules/,
  addRule('import { luck } from "./luck.ts";'),
);
refuses("luck in Godot rules", /play_rules\.gd:\d+ uses "randf" inside the rules/, (root) =>
  change(root, "games/lamps/world/play_rules.gd", (text) => `${text}\nvar luck := randf()\n`),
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
const buildFile = (modules: string) => (root: string) =>
  put(
    root,
    "games/tides/Source/TideRules/TideRules.Build.cs",
    `public class TideRules : ModuleRules\n{\n  public TideRules(ReadOnlyTargetRules Target) : base(Target)\n  {\n${modules}\n  }\n}\n`,
  );
refuses(
  "Unreal rules that need the engine, in a file of many lines",
  /may depend only on Core/,
  buildFile('    PublicDependencyModuleNames.AddRange(new string[] { "Core", "Engine" });'),
);
accepts(
  "Unreal rules that name the engine only in a comment",
  buildFile(
    '    PublicDependencyModuleNames.Add("Core");\n    // PublicDependencyModuleNames.Add("Engine");',
  ),
);
accepts(
  "Unreal rules that name a folder after their modules",
  buildFile(
    '    PublicDependencyModuleNames.AddRange(new string[] { "Core" });\n    PublicIncludePaths.Add(Path.Combine(ModuleDirectory, "Public"));',
  ),
);
accepts(
  "a comment in rules that mentions luck",
  addRule("// Never Math.random, see chance.logic.ts"),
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
  (root) => put(root, "games/kites/wind.ts", 'import "../../libraries/counting/core/index.ts";'),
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

const tool = "libraries/counting";
refuses(
  "a tool that names an engine",
  /index\.ts:1 is shared by every engine, but names one: Godot/,
  (root) => put(root, `${tool}/core/index.ts`, "// Godot counts from 0\n"),
);
refuses("a tool with an engine inside a longer name", /names one: Unity/, (root) =>
  put(root, `${tool}/core/next.ts`, "export const isUnity = false;"),
);
refuses("a tool with an engine in small letters", /names one: Godot/, (root) =>
  put(root, `${tool}/core/next.ts`, "export const godotPath = 1;"),
);
accepts("a tool that uses an everyday word", (root) =>
  put(
    root,
    `${tool}/core/next.ts`,
    "// Strange numbers bring no unity to a community\nexport const next = 1;\n",
  ),
);
refuses("a tool that treats one engine differently", /names one: Unity/, (root) =>
  put(root, `${tool}/commands/run.ts`, 'if (engine === "unity") {}'),
);
refuses(
  "a format that names an engine",
  /count\.schema\.json:\d+ is shared by every engine, but names one: Unreal/,
  (root) =>
    merge(root, `${tool}/schemas/count.schema.json`, {
      description: "As in Unreal",
    }),
);
refuses("a tool with a piece nobody tests", /csharp is not named in .*module\.json/, (root) =>
  put(root, `${tool}/csharp/Count.cs`, "class Count {}"),
);
refuses("a tool that names a piece it lost", /names a piece that is not here: "shaders"/, (root) =>
  merge(root, `${tool}/module.json`, { pieces: { shaders: { notTested: "None" } } }),
);
accepts("a tool in a language nobody thought of", (root) => {
  merge(root, `${tool}/module.json`, {
    pieces: { typescript: { test: ["node", "--test"] }, csharp: { test: ["dotnet", "test"] } },
  });
  put(root, `${tool}/csharp/CountTest.cs`, '// Reads "../schemas/count.example.json"\n');
});
refuses("a tool that forgets its examples", /never reads the examples in/, (root) =>
  rmSync(join(root, `${tool}/core/count.test.ts`)),
);
refuses(
  "a tool that knows one game",
  /index\.ts:1 is shared, but knows one game: games\/kites/,
  (root) => put(root, `${tool}/core/index.ts`, 'export const isWindy = game === "kites";\n'),
);
refuses(
  "an example that breaks its own format",
  /count\.example\.json It needs "count"\. Follow libraries\/counting\/schemas\/count\.schema\.json$/,
  (root) => put(root, `${tool}/schemas/count.example.json`, {}),
);
accepts("the examples of a format in a folder of their own", (root) => {
  rmSync(join(root, `${tool}/schemas/count.example.json`));
  put(root, `${tool}/schemas/examples/count.example.json`, { count: 3 });
  put(root, `${tool}/schemas/examples/count.most.example.json`, { count: 9 });
});
refuses(
  "an example in a folder of its own that breaks its format",
  /examples\/count\.most\.example\.json It needs "count"/,
  (root) => put(root, `${tool}/schemas/examples/count.most.example.json`, {}),
);
refuses("a format without an example", /has no example/, (root) =>
  rmSync(join(root, `${tool}/schemas/count.example.json`)),
);
refuses(
  "tools that need each other",
  /needs itself: libraries\/counting -> libraries\/timing -> libraries\/counting/,
  (root) => {
    addTool(root, "timing");
    merge(root, "libraries/timing/package.json", {
      dependencies: { "@melodic-software/counting": "*" },
    });
    merge(root, `${tool}/package.json`, {
      dependencies: { "@melodic-software/timing": "*" },
    });
  },
);

refuses(
  "a format that is not named for its file",
  /count\.schema\.json calls its format "tally", but the file is named for "count"/,
  (root) =>
    merge(root, `${tool}/schemas/count.schema.json`, {
      properties: { format: { const: "tally" } },
    }),
);
refuses(
  "one format among several that is not named for its file",
  /calls its format "tally", but the file is named for "count"/,
  (root) =>
    merge(root, `${tool}/schemas/count.schema.json`, {
      oneOf: [{ properties: { format: { enum: ["count", "tally"] } } }],
    }),
);
accepts("an older version of a format, and a part with a format of its own", (root) => {
  put(root, `${tool}/schemas/count-v1.schema.json`, {
    properties: {
      format: { const: "count" },
      picture: { properties: { format: { enum: ["png"] } } },
    },
  });
  put(root, `${tool}/schemas/count-v1.example.json`, {});
});

const usesType = (root: string): void => {
  put(root, `${tool}/schemas/count.schema.json`, {
    title: "Count",
    type: "object",
    required: ["count"],
    properties: { count: { type: "number", description: "How many there are." } },
  });
  put(
    root,
    `${tool}/core/index.ts`,
    'import type { Count } from "./generated/count.ts";\n\nexport const next = ({ count }: Count): number => count + 1;\n',
  );
};
const madeType = `${tool}/core/generated/count.ts`;
test("a type is made from the format that a tool imports it from", async () => {
  await inspectAfter(async (root) => {
    usesType(root);
    await generate(root);
    assert.match(readText(root, madeType), /How many there are\.[\s\S]*count: number;/);
  });
});
test("a type is made for a folder that others take it from", async () => {
  await inspectAfter(async (root) => {
    const folder = addWholeTool(root, "flags");
    await generate(root);
    assert.match(
      readText(root, `${folder}/core/generated/wave.ts`),
      /^export interface Wave [\s\S]*height: number;/m,
    );
  });
});
test("the helper types of a format are exported only when somebody imports them", async () => {
  await inspectAfter(async (root) => {
    usesType(root);
    put(root, `${tool}/schemas/count.schema.json`, {
      title: "Count",
      type: "object",
      required: ["count"],
      properties: { count: { $ref: "#/$defs/amount" }, last: { $ref: "#/$defs/moment" } },
      $defs: { amount: { type: "number" }, moment: { type: "string" } },
    });
    put(
      root,
      `${tool}/core/last.ts`,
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
    change(root, `${tool}/schemas/count.schema.json`, (text) => text.replace("many", "few"));
  },
);
refuses(
  "a type that nobody imports any more",
  /generated\/count\.ts is made from/,
  async (root) => {
    usesType(root);
    await generate(root);
    put(root, `${tool}/core/index.ts`, "export const next = 1;\n");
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
  /says it moved to libraries\/wind, which does not exist/,
  (root) =>
    merge(root, record, {
      ending: {
        ...ending,
        kind: "kept as a tool",
        movedTo: "libraries/wind",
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
const editRecord =
  (...edits: [from: string | RegExp, to: string][]) =>
  (root: string): void =>
    change(root, `${light}.license`, (text) =>
      edits.reduce((edited, [from, to]) => edited.replace(from, to), text),
    );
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
  editRecord([/^SPDX-FileCopyrightText.*\n/, ""]),
);
refuses(
  "a license that forbids passing it on",
  /has the license "LicenseRef-Fab-Standard", which is not on the list/,
  editRecord(["LicenseRef-Not-Chosen", "LicenseRef-Fab-Standard"]),
);
refuses(
  "a web page saved as a picture",
  /is named \.png, but holds text: a failed download/,
  (root) => put(root, "games/kites/art/kite.png", "<html>"),
);
refuses(
  "a record that says next to nothing",
  /does not say who made it, or who owns it/,
  editRecord([/Text: .*/, "Text: x"]),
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
  put(root, "games/lamps/world/a.tscn", `${"<".repeat(7)} HEAD\n`),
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
  "a packed file that a later commit only gives another name",
  /kit\.zip in commit \w{8} looks like .*Do not push/,
  (root) => {
    put(root, "games/kites/kit.zip", "kit\n");
    commit(root);
    askGit(root, "mv", "games/kites/kit.zip", "games/kites/kit.txt");
    commit(root);
  },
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

function problemsOf(
  check: (repository: Repository, report: Report) => void,
  spoil: (root: string) => void,
  spoilLater = (_root: string): void => {},
): string {
  const root = mkdtempSync(join(workshop, "one-check-"));
  cpSync(good, root, { recursive: true });
  spoil(root);
  const repository = openRepository(root);
  spoilLater(root);
  const report = new Report();
  check(repository, report);
  return report.problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
}

const noScanner = !isOnThisComputer("gitleaks") && "gitleaks is not on this computer";
test("a scanner that fails is not a scanner that found nothing", { skip: noScanner }, () => {
  const problems = problemsOf(checkSecrets, (root) => put(root, ".gitleaks.toml", "[broken"));
  assert.match(problems, /because gitleaks failed/);
});
test("a secret", { skip: noScanner }, () => {
  const token = ["ghp", "wWPw5k4aXcaT4fNP0UcnZwJUVFk6LO0pINUx"].join("_");
  const problems = problemsOf(checkSecrets, (root) =>
    put(root, "games/kites/wind.ts", `const token = "${token}";\n`),
  );
  assert.match(problems, /wind\.ts:1 holds what looks like a secret/);
});

const copied = Array.from(
  { length: 40 },
  (_, step) => `export const add${step} = (a: number) => a + ${step};`,
);
const putCopies = (root: string, ...paths: string[]): void => {
  for (const path of paths) {
    put(root, path, `${copied.join("\n")}\n`);
  }
};
test("code that two tools hold twice", () => {
  const problems = problemsOf(checkCopies, (root) => {
    putCopies(root, `${tool}/core/add.ts`, "tools/timing/core/add.ts");
    put(root, ".jscpd.json", { ignore: ["**/*"] });
  });
  assert.match(
    problems,
    /^libraries\/counting\/core\/add\.ts:1 holds the same 40 lines as tools\/timing\/core\/add\.ts:1.*Keep them in one place/,
  );
});
test("a game and an experiment cannot hold the same code", () => {
  const problems = problemsOf(checkCopies, (root) => {
    const short = copied.slice(0, 6).join("\n");
    put(root, "games/kites/add.ts", short);
    put(root, "experiments/boats/add.ts", short);
  });
  assert.match(problems, /experiments\/boats\/add.ts:1 .*6 lines.*games\/kites\/add.ts:1/);
});
test("short code lines count once each even where runs overlap", () => {
  const wind = "games/kites/wind.ts";
  const waves = "experiments/boats/waves.ts";
  const short = Array.from({ length: 11 }, (_, at) => `run${at}();`);
  const problems = problemsOf(checkCopies, (root) => {
    put(root, wind, short.join("\n"));
    put(root, waves, short.join("\n// next\n\n  "));
    put(root, list, { [wind]: { copiedLines: 11 }, [waves]: { copiedLines: 11 } });
  });
  assert.equal(problems, "");
});
test("a private game cannot copy the public code it uses", () => {
  const root = mkdtempSync(join(elsewhere, "copies-"));
  askGit(root, "init", "--quiet");
  const original = "tools/repository-checks/report.ts";
  put(root, "games/kites/report.ts", readText(house, original));
  const report = new Report();
  checkCopies(openRepository(root), report);
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0]?.what ?? "", /public tools\/repository-checks\/report.ts/);
});
test("a repository with its own layout can run just the three code checks", () => {
  const root = mkdtempSync(join(elsewhere, "code-"));
  askGit(root, "init", "--quiet");
  const command = (name: string, ...words: string[]) =>
    run(
      "node",
      [join(house, `tools/repository-checks/commands/${name}.ts`), "--root", root, ...words],
      { cwd: house },
    );
  const one = "games/paper-moon/wing.ts";
  const other = "experiments/boats/sail.ts";
  const body = [
    "const mark = /fold-here/;",
    "lift(37);",
    ...Array.from({ length: 8 }, (_, step) => `fold${step}();`),
  ].join("\n");
  put(root, one, body);
  put(root, other, body);
  const refused = command("check", "--only", "code");
  assert.equal(refused.status, 1);
  assert.match(refused.output, /37 beside argument 1/);
  assert.match(refused.output, /pattern \/fold-here\//);
  assert.match(refused.output, /same 10 lines/);
  const counts = command("values-left", "--counts");
  assert.equal(counts.status, 0);
  const perFile = { unnamedNumbers: 1, copiedFacts: 1, copiedLines: 10 };
  assert.deepEqual(JSON.parse(counts.output), { [one]: perFile, [other]: perFile });
  put(root, list, JSON.parse(counts.output));
  const accepted = command("check", "--only", "code");
  assert.equal(accepted.status, 0, accepted.output);
});
test("code that may be there twice, and data that looks alike", () => {
  const problems = problemsOf(checkCopies, (root) => {
    putCopies(
      root,
      `${tool}/core/add.ts`,
      `${tool}/core/generated/add.ts`,
      `${tool}/core/vendor/add.ts`,
      "tools/repository-checks/create-game/templates/browser/add.ts",
      "games/kites/vendor/add.ts",
      "experiments/boats/generated/add.ts",
    );
    for (const name of ["add.tool.json", "take.tool.json", "add.example.json", "package.json"]) {
      put(root, `${tool}/commands/${name}`, { ...copied });
    }
  });
  assert.equal(problems, "");
});
test("a game and an experiment that share no code", () => {
  const problems = problemsOf(checkCopies, (root) =>
    rmSync(join(root, "libraries"), { recursive: true }),
  );
  assert.equal(problems, "");
});
test("a search for copies that fails is not one that found nothing", () => {
  const problems = problemsOf(
    checkCopies,
    () => {},
    (root) => rmSync(join(root, "libraries"), { recursive: true }),
  );
  assert.match(problems, /could not be looked for, because jscpd failed: Error: .* libraries/);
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
  const { gaps } = await reportAfter(() => {});
  assert.match(JSON.stringify([...gaps]), /Whether the same run can be repeated.*games\/orchard/);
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

const recordOwner = "SPDX-FileCopyrightText: Melodic Software";
const recordLicense = "SPDX-License-Identifier: LicenseRef-Not-Chosen";
const recordSource = "madeFrom: Three circles, no other source";
refuses(
  "an asset record with a placeholder owner",
  /uses a placeholder "unknown" for who made it/,
  editRecord([recordOwner, "SPDX-FileCopyrightText: unknown"]),
);
refuses(
  "an asset record with an external URL marked as LicenseRef-Not-Chosen",
  /came from a web address, but uses LicenseRef-Not-Chosen/,
  editRecord([recordSource, "madeFrom: https://example.com/a.svg"]),
);
accepts(
  "a third-party web asset with a real redistributable license and maker",
  editRecord(
    [recordOwner, "SPDX-FileCopyrightText: Open Art Studio"],
    [recordLicense, "SPDX-License-Identifier: CC0-1.0"],
    [recordSource, "madeFrom: https://example.com/a.svg"],
  ),
);
refuses(
  "an asset record admitting commercial-game extraction",
  /records provenance that indicates a ripped or extracted commercial asset/,
  editRecord(
    [recordLicense, "SPDX-License-Identifier: CC0-1.0"],
    [recordSource, "madeFrom: ripped from a console title"],
  ),
);

test("the real command ends with an error when it refuses something", async () => {
  const root = join(workshop, "refused");
  cpSync(good, root, { recursive: true });
  const command = [
    join(house, "tools/repository-checks/commands/check.ts"),
    "--files-only",
    "--root",
    root,
  ];
  assert.equal(run("node", command, { cwd: house }).status, 0);
  put(root, "brief.txt", "Call Ada");
  const { status, output } = run("node", command, { cwd: house });
  assert.match(output, /NOT CHECKED\n {2}What the other checks would find/);
  assert.match(output, /REFUSED: 1 to correct/);
  assert.equal(status, 1);
});

test("listFiles skips sandbox character devices while keeping regular files and links", () => {
  const root = mkdtempSync(join(workshop, "char-device-"));
  cpSync(good, root, { recursive: true });
  put(root, ".env", "");
  put(root, "games/kites/note.txt", "ok\n");
  symlinkSync("../lamps", join(root, "games/kites/lamps"));
  const maskedPath = join(root, ".env");
  const charDeviceStat =
    process.platform === "win32" ? { isCharacterDevice: () => true } : lstatSync("/dev/null");
  const files = listFiles(root, (file: string) =>
    file === maskedPath ? charDeviceStat : lstatSync(file, { throwIfNoEntry: false }),
  );
  assert.ok(!files.includes(".env"), "character-device bind mount should be skipped");
  assert.ok(files.includes("games/kites/note.txt"), "regular files should stay listed");
  assert.ok(
    files.includes("games/kites/lamps"),
    "symlinks must stay listed so layout refuses them",
  );
});

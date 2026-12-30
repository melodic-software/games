import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { makeGame } from "../create-game/make-game.ts";
import { Report } from "../report.ts";
import { openRepository } from "../repository.ts";
import { askGit } from "../run.ts";
import { change, merge, put, tryChecks } from "../try-checks.ts";
import { checkProjects } from "./projects.ts";

const { accepts, refuses, good, reportAfter } = tryChecks((root) => {
  makeGame(root, {
    folder: "games/kites",
    engine: "browser",
    mayBeSold: false,
  });
  makeGame(root, { folder: "games/lamps", engine: "godot", mayBeSold: false });
  makeGame(root, {
    folder: "games/orchard",
    engine: "unity",
    mayBeSold: false,
  });
  makeGame(root, { folder: "games/tides", engine: "unreal", mayBeSold: false });
  put(root, "experiments/boats/experiment.json", {
    question: "Is it fun?",
    measure: "Second runs",
    stopRule: "One hour",
  });
  put(root, "experiments/boats/game.json", {
    title: "Boats",
    summary: "Float",
    engine: "none",
    start: ["node", "float.ts"],
    places: [{ kind: "download" }],
    mayBeSold: false,
  });
  put(root, "experiments/boats/float.ts", "export const afloat = true;");
});

accepts("a repository with a game for each engine and an experiment is good", () => {});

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
  merge(root, "games/kites/game.json", {
    start: ["npx", "vite"],
    test: undefined,
  });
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

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

import { checkTypes } from "../check-types.ts";
import { makeGame } from "../create-game/make-game.ts";
import { keepEngine } from "../engine-program.ts";
import { Report } from "../report.ts";
import { house, openRepository } from "../repository.ts";
import { askGit, run } from "../run.ts";
import { merge, put } from "../try-checks.ts";
import { foldersInEveryCopy, openProjects, piecesOfShard, testTools } from "./open-projects.ts";

mkdirSync(join(house, ".work"), { recursive: true });

interface Change {
  readonly engine?: string;
  readonly spoil: (game: string, root: string) => void;
}

/** Everything the full check does with a game, apart from looking at its files. */
async function openAfter({
  engine = "browser",
  spoil,
}: Change): Promise<{ problems: string; gaps: string }> {
  const root = mkdtempSync(join(house, ".work", "open-test-"));
  try {
    askGit(root, "init", "--quiet");
    makeGame(root, { folder: "games/kites", engine, mayBeSold: false });
    spoil(join(root, "games/kites"), root);
    const report = new Report();
    const repository = openRepository(root);
    checkTypes(repository, report);
    await testTools(repository, report);
    openProjects(repository, report, []);
    return {
      problems: report.problems.map(({ where, what }) => `${where} ${what}`).join("\n"),
      gaps: [...report.gaps].map(([why, places]) => `${places.join(", ")} ${why}`).join("\n"),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const setTest = (game: string, words: string[]): void => merge(game, "game.json", { test: words });

test("a good game opens", async () => {
  const { problems, gaps } = await openAfter({ spoil: () => {} });
  assert.equal(problems, "");
  assert.doesNotMatch(gaps, /tests anything/);
});

for (const [name, message, spoil] of [
  [
    "a game that lacks a file it uses",
    /play\.presentation\.ts/,
    (game: string) => rmSync(join(game, "rendering/play.presentation.ts")),
  ],
  [
    "a file that Git leaves out",
    /fails:[\s\S]*light\.svg/,
    (game: string) => put(game, ".gitignore", "/dist/\n/art/\n"),
  ],
  [
    "a game whose own tests fail",
    /fails: "npm test"/,
    (game: string) => put(game, "simulation/wind.test.ts", 'throw new Error("No wind");\n'),
  ],
  [
    "a game that changes itself when it is opened",
    /changes when it is opened: .*index\.html/,
    (game: string) => put(game, ".gitignore", "/node_modules/\n"),
  ],
  [
    "a game whose tests were deleted",
    /fails: "npm test" [\s\S]*tests 0/,
    (game: string) => rmSync(join(game, "simulation/play.test.ts")),
  ],
  [
    "a value of the wrong type",
    /Types do not fit in 1 places:\s+games\/kites\/wind\.ts/,
    (game: string) => put(game, "wind.ts", 'export const wind: number = "strong";\n'),
  ],
] as const) {
  test(name, async () => assert.match((await openAfter({ spoil })).problems, message));
}

test("a failing test counts, even when nothing here can open the engine", async () => {
  const spoil = (game: string): void => setTest(game, ["node", "-e", "process.exit(1)"]);
  assert.match((await openAfter({ engine: "unity", spoil })).problems, /games\/kites fails:/);
});

test("a test command that tests nothing is named", async () => {
  const spoil = (game: string): void => setTest(game, ["node", "--version"]);
  assert.match(
    (await openAfter({ spoil })).gaps,
    /games\/kites Whether "node --version" tests anything/,
  );
});

function useTool(game: string, root: string, leftOut: string): void {
  const tool = join(root, "libraries/wind");
  const manifest = { name: "@try/wind", type: "module", exports: "./wind.ts" };
  const pieces = { typescript: { notTested: "The game tests it" } };
  put(root, "libraries/wind/module.json", { pieces });
  put(tool, "package.json", manifest);
  put(tool, "wind.ts", 'export { strength } from "./strength.ts";\n');
  put(tool, "strength.ts", "export const strength = 3;\n");
  put(tool, ".gitignore", leftOut);
  mkdirSync(join(root, "node_modules/@try"), { recursive: true });
  symlinkSync("../../libraries/wind", join(root, "node_modules/@try/wind"));
  put(root, ".gitignore", "node_modules\n");
  put(game, "simulation/wind.test.ts", 'import "@try/wind";\n');
}

test("a shared tool is used from the clean copy, so a file that Git leaves out is missed", async () => {
  const good = await openAfter({ spoil: (game, root) => useTool(game, root, "") });
  assert.doesNotMatch(good.problems, /games\/kites fails/);
  const bad = await openAfter({ spoil: (game, root) => useTool(game, root, "strength.ts\n") });
  assert.match(bad.problems, /games\/kites fails: "npm test"[\s\S]*strength\.ts/);
});

test("a tool that needs another version of a package than the rest is tested with its own", async () => {
  const { problems } = await openAfter({
    spoil: (_game, root) => {
      const tool = "libraries/wind";
      const test = ["node", "--test"];
      put(root, ".gitignore", "node_modules\n");
      put(root, "libraries/wind/module.json", { pieces: { command: { test } } });
      put(root, `${tool}/package.json`, { name: "@try/wind", type: "module" });
      for (const [folder, version] of [
        ["", 1],
        [`${tool}/`, 2],
      ]) {
        const manifest = { name: "gust", exports: "./gust.js" };
        put(root, `${folder}node_modules/gust/package.json`, manifest);
        put(root, `${folder}node_modules/gust/gust.js`, `exports.version = ${version};\n`);
      }
      put(
        root,
        `${tool}/wind.test.js`,
        'import assert from "node:assert";\nimport gust from "gust";\nassert.equal(gust.version, 2);\n',
      );
    },
  });
  assert.doesNotMatch(problems, /libraries\/wind/);
});

test("a page without a build step opens", async () => {
  const spoil = (game: string): void => {
    rmSync(join(game, "package.json"));
    setTest(game, ["node", "--test"]);
  };
  assert.equal((await openAfter({ spoil })).problems, "");
});

test("every piece of a tool is tested in its own language, or named", async () => {
  const { problems, gaps } = await openAfter({
    spoil: (_game, root) => {
      const tool = join(root, "libraries/wind");
      const pieces = {
        failing: { test: ["node", "-e", "process.exit(1)"] },
        absent: { test: ["no-such-program"] },
        shaders: { notTested: "It needs a graphics card" },
        partly: { test: ["node", "--test"], notTested: "Storms need a real coast" },
      };
      put(tool, "module.json", { pieces });
      for (const piece of Object.keys(pieces)) {
        put(tool, `${piece}/wind.txt`, "Wind\n");
      }
      const tests = [
        'import test from "node:test";',
        'test("blows", () => {});',
        'test("is seen", { skip: "No browser here" }, () => {});',
        'test("is heard", { todo: true });',
      ];
      put(tool, "partly/wind.test.mjs", tests.join("\n"));
    },
  });
  assert.match(problems, /wind\/failing fails/);
  assert.match(gaps, /wind\/absent "no-such-program"\. no-such-program is not on this computer/);
  assert.match(gaps, /wind\/shaders Whether it works\. It needs a graphics card/);
  assert.match(gaps, /wind\/partly A part that no automatic test covers\. Storms need/);
  assert.match(gaps, /wind\/partly .*did not run: skipped 1\. todo 1\. No browser here/);
});

test("a tool with tests that its module.json does not run is refused", async () => {
  const problemsWhen = async (command: object, file = "wind.test.ts"): Promise<string> =>
    (
      await openAfter({
        spoil: (_game, root) => {
          const tool = join(root, "libraries/wind");
          put(tool, "module.json", { pieces: { command } });
          put(tool, "package.json", { name: "@try/wind" });
          put(
            tool,
            `commands/${file}`,
            'import test from "node:test";\ntest("blows", () => {});\n',
          );
        },
      })
    ).problems;
  assert.match(
    await problemsWhen({ notTested: "Later" }),
    /libraries\/wind has tests that nothing runs: commands\/wind\.test\.ts/,
  );
  assert.equal(await problemsWhen({ test: ["node", "--test"] }), "");
  assert.equal(await problemsWhen({ notTested: "Later" }, "wind.test.json"), "");
});

test("a tool finds the browsers of this computer, although its settings stay in the copy", async () => {
  const { problems } = await openAfter({
    spoil: (_game, root) => {
      const tool = join(root, "libraries/wind");
      const code =
        'const { PLAYWRIGHT_BROWSERS_PATH: browsers = "", XDG_CACHE_HOME: cache } = process.env;\nprocess.exit(cache && browsers && !browsers.startsWith(cache) ? 0 : 1);\n';
      const pieces = { command: { test: ["node", "commands/look.mjs"] } };
      put(tool, "module.json", { pieces });
      put(tool, "package.json", { name: "@try/wind" });
      put(tool, "commands/look.mjs", code);
    },
  });
  assert.doesNotMatch(problems, /libraries\/wind/);
});

test("a tool with a folder that its module.json does not name", async () => {
  const { gaps } = await openAfter({
    spoil: (_game, root) => {
      put(root, "libraries/scale/module.json", { pieces: {} });
      put(root, "libraries/scale/python/test_size.py", "");
    },
  });
  assert.match(gaps, /libraries\/scale\/python Whether it works/);
});

test("the shards of the tool tests together hold every piece once", () => {
  const folders = ["libraries/wind", "tools/scale", "libraries/kite", "tools/anchor", "tools/buoy"];
  const pieces = folders.map((folder) => ({ folder }));
  for (const total of [1, 2, 3, folders.length + 1]) {
    const held = Array.from({ length: total }, (_, index) =>
      piecesOfShard(pieces, { index: index + 1, total }).map(({ folder }) => folder),
    ).flat();
    assert.deepEqual(new Set(held), new Set(folders), `${total} shards`);
    assert.equal(held.length, folders.length, `${total} shards`);
  }
});

const workflow = readFileSync(join(house, ".github/workflows/pr-require-checks.yml"), "utf8");
function pathsOfFilter(name: string): string[] {
  const lines = workflow.split("\n").map((line) => line.trim());
  const below = lines.slice(lines.indexOf(`${name}:`) + 1);
  return below.slice(
    0,
    below.findIndex((line) => line === "" || line.endsWith(":")),
  );
}

test("a change in anything that a clean copy holds opens the projects again", () => {
  const paths = pathsOfFilter("engines");
  for (const folder of [...foldersInEveryCopy, "games", "experiments"]) {
    assert.ok(paths.includes(`${folder}/**`), `${folder}/** is not in: ${paths.join(" ")}`);
  }
});

test("a change in the rules for types checks the types again", () => {
  const { extends: base } = JSON.parse(readFileSync(join(house, "tsconfig.json"), "utf8"));
  const folder = dirname(join(base)).replaceAll("\\", "/");
  const paths = pathsOfFilter("code");
  assert.ok(paths.includes(`${folder}/**`), `${folder}/** is not in: ${paths.join(" ")}`);
});

test("an engine that was only partly unpacked is not kept", () => {
  const root = mkdtempSync(join(house, ".work", "engine-test-"));
  try {
    put(root, "made/program", "An engine\n");
    put(root, "made/world", Buffer.alloc(200_000));
    run("tar", ["-cf", "engine.tar", "-C", "made", "program", "world"], { cwd: root });
    const whole = readFileSync(join(root, "engine.tar"));
    const download = { address: "https://example.org/engine.tar", program: "program" };
    const home = join(root, "engine");
    assert.throws(() => keepEngine(whole.subarray(0, 50_000), download, home), /could not unpack/);
    assert.equal(existsSync(home), false);
    keepEngine(whole, download, home);
    assert.equal(readFileSync(join(home, "program"), "utf8"), "An engine\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

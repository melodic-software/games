import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { checkTypes } from "../check-types.ts";
import { Report } from "../report.ts";
import { house, openRepository } from "../repository.ts";
import { askGit } from "../run.ts";
import { parentFoldersOf, readSettings, settingsFile } from "../settings.ts";
import { addLibraryWithPicture, merge, put, useOwnSettings } from "../try-rules.ts";
import { readTimes } from "./measured-times.ts";
import { targetsOfShard, testTools } from "./open-projects.ts";

mkdirSync(join(house, ".work"), { recursive: true });

type Change = (library: string, root: string) => void;

/** Everything the full check does with the libraries, apart from looking at their files. */
async function testAfter(
  spoil: Change,
): Promise<{ problems: string; gaps: string; timed: string[] }> {
  const root = mkdtempSync(join(house, ".work", "open-test-"));
  try {
    askGit(root, "init", "--quiet");
    useOwnSettings(root);
    put(root, "tsconfig.json", {
      extends: join(house, "tsconfig.json"),
      compilerOptions: { typeRoots: [join(house, "node_modules/@types")] },
      include: ["libraries", "tools"],
    });
    spoil(join(root, addLibraryWithPicture(root, "kites")), root);
    const report = new Report();
    const repository = openRepository(root);
    checkTypes(repository, report);
    await testTools(repository, report);
    return {
      problems: report.problems.map(({ where, what }) => `${where} ${what}`).join("\n"),
      gaps: [...report.gaps].map(([why, places]) => `${places.join(", ")} ${why}`).join("\n"),
      timed: Object.keys(readTimes(root)),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const setTest = (library: string, words: string[]): void =>
  merge(library, "module.json", { targets: { typescript: { test: words } } });

test("a good library passes", async () => {
  const { problems, gaps } = await testAfter(() => {});
  assert.equal(problems, "");
  assert.doesNotMatch(gaps, /tests anything/);
});

for (const [name, message, spoil] of [
  [
    "a library that lacks a file it uses",
    /libraries\/kites fails: "node --test"[\s\S]*height\.ts/,
    (library: string) => rmSync(join(library, "browser/height.ts")),
  ],
  [
    "a file that Git leaves out",
    /libraries\/kites fails:[\s\S]*light\.svg/,
    (library: string) => put(library, "browser/.gitignore", "/art/\n"),
  ],
  [
    "a library whose own tests fail",
    /libraries\/kites fails: "node --test"/,
    (library: string) => put(library, "browser/wind.test.ts", 'throw new Error("No wind");\n'),
  ],
  [
    "a library whose tests were deleted",
    /libraries\/kites fails: "node --test" [\s\S]*tests 0/,
    (library: string) => rmSync(join(library, "browser/index.test.ts")),
  ],
  [
    "a value of the wrong type",
    /Types do not fit in 1 places:\s+libraries\/kites\/browser\/wind\.ts/,
    (library: string) => put(library, "browser/wind.ts", 'export const wind: number = "strong";\n'),
  ],
] as const) {
  test(name, async () => assert.match((await testAfter(spoil)).problems, message));
}

test("the time of a module is kept when it passes, and not when it fails", async () => {
  const { timed } = await testAfter((_library, root) => {
    put(root, "libraries/wind/module.json", {
      targets: { command: { test: ["no-such-program"] } },
    });
    put(root, "libraries/wind/package.json", { name: "@try/wind" });
  });
  assert.deepEqual(timed, ["libraries/kites"]);
});

test("a test command that tests nothing is named", async () => {
  const { gaps } = await testAfter((library) => setTest(library, ["node", "--version"]));
  assert.match(gaps, /libraries\/kites Whether "node --version" tests anything/);
});

function useTool(library: string, root: string, leftOut: string): void {
  const tool = join(root, "libraries/wind");
  const manifest = { name: "@try/wind", type: "module", exports: "./wind.ts" };
  const targets = { typescript: { notTested: "The library that uses it tests it" } };
  put(root, "libraries/wind/module.json", { targets });
  put(tool, "package.json", manifest);
  put(tool, "wind.ts", 'export { strength } from "./strength.ts";\n');
  put(tool, "strength.ts", "export const strength = 3;\n");
  put(tool, ".gitignore", leftOut);
  mkdirSync(join(root, "node_modules/@try"), { recursive: true });
  symlinkSync("../../libraries/wind", join(root, "node_modules/@try/wind"));
  put(root, ".gitignore", "node_modules\n");
  put(library, "browser/wind.test.ts", 'import "@try/wind";\n');
}

test("a shared tool is used from the clean copy, so a file that Git leaves out is missed", async () => {
  const good = await testAfter((library, root) => useTool(library, root, ""));
  assert.doesNotMatch(good.problems, /libraries\/kites fails/);
  const bad = await testAfter((library, root) => useTool(library, root, "strength.ts\n"));
  assert.match(bad.problems, /libraries\/kites fails: "node --test"[\s\S]*strength\.ts/);
});

test("a tool that needs another version of a package than the rest is tested with its own", async () => {
  const { problems } = await testAfter((_library, root) => {
    const tool = "libraries/wind";
    const test = ["node", "--test"];
    put(root, ".gitignore", "node_modules\n");
    put(root, "libraries/wind/module.json", { targets: { command: { test } } });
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
  });
  assert.doesNotMatch(problems, /libraries\/wind/);
});

test("every target of a tool is tested in its own language, or named", async () => {
  const { problems, gaps } = await testAfter((_library, root) => {
    const tool = join(root, "libraries/wind");
    const targets = {
      failing: { test: ["node", "-e", "process.exit(1)"] },
      absent: { test: ["no-such-program"] },
      shaders: { notTested: "It needs a graphics card" },
      partly: { test: ["node", "--test"], notTested: "Storms need a real coast" },
    };
    put(tool, "module.json", { targets });
    for (const target of Object.keys(targets)) {
      put(tool, `${target}/wind.txt`, "Wind\n");
    }
    const tests = [
      'import test from "node:test";',
      'test("blows", () => {});',
      'test("is seen", { skip: "No browser here" }, () => {});',
      'test("is heard", { todo: true });',
    ];
    put(tool, "partly/wind.test.mjs", tests.join("\n"));
  });
  assert.match(problems, /wind\/failing fails/);
  assert.match(gaps, /wind\/absent "no-such-program"\. no-such-program is not on this computer/);
  assert.match(gaps, /wind\/shaders Whether it works\. It needs a graphics card/);
  assert.match(gaps, /wind\/partly What no automatic test covers\. Storms need/);
  assert.match(gaps, /wind\/partly .*did not run: skipped 1\. todo 1\. No browser here/);
});

test("a tool with tests that its module.json does not run is refused", async () => {
  const problemsWhen = async (command: object, file = "wind.test.ts"): Promise<string> =>
    (
      await testAfter((_library, root) => {
        const tool = join(root, "libraries/wind");
        put(tool, "module.json", { targets: { command } });
        put(tool, "package.json", { name: "@try/wind" });
        put(tool, `commands/${file}`, 'import test from "node:test";\ntest("blows", () => {});\n');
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
  const { problems } = await testAfter((_library, root) => {
    const tool = join(root, "libraries/wind");
    const code =
      'const { PLAYWRIGHT_BROWSERS_PATH: browsers = "", XDG_CACHE_HOME: cache } = process.env;\nprocess.exit(cache && browsers && !browsers.startsWith(cache) ? 0 : 1);\n';
    const targets = { command: { test: ["node", "commands/look.mjs"] } };
    put(tool, "module.json", { targets });
    put(tool, "package.json", { name: "@try/wind" });
    put(tool, "commands/look.mjs", code);
  });
  assert.doesNotMatch(problems, /libraries\/wind/);
});

test("a tool with a folder that its module.json does not name", async () => {
  const { gaps } = await testAfter((_library, root) => {
    put(root, "libraries/scale/module.json", { targets: {} });
    put(root, "libraries/scale/python/test_size.py", "");
  });
  assert.match(gaps, /libraries\/scale\/python Whether it works/);
});

test("the shards of the tool tests together hold every target once", () => {
  const folders = ["libraries/wind", "tools/scale", "libraries/kite", "tools/anchor", "tools/buoy"];
  const targets = folders.map((folder) => ({ folder }));
  for (const total of [1, 2, 3, folders.length + 1]) {
    const held = Array.from({ length: total }, (_, index) =>
      targetsOfShard(targets, { index: index + 1, total }).map(({ folder }) => folder),
    ).flat();
    assert.deepEqual(new Set(held), new Set(folders), `${total} shards`);
    assert.equal(held.length, folders.length, `${total} shards`);
  }
});

test("each shard runs a share of the test files of a large module, and each file runs once", async () => {
  const root = mkdtempSync(join(house, ".work", "open-test-"));
  try {
    askGit(root, "init", "--quiet");
    useOwnSettings(root);
    const test = ["node", "--test"];
    const ran = join(root, "ran");
    const tests: string[] = [];
    for (const [name, count] of [
      ["libraries/kites", 5],
      ["libraries/wind", 2],
      ["tools/anchor", 3],
    ] as const) {
      put(root, `${name}/module.json`, { targets: { command: { test } } });
      put(root, `${name}/package.json`, { name: `@try/${name.split("/")[1]}`, type: "module" });
      for (let file = 1; file <= count; file += 1) {
        const path = `${name}/try-${file}.test.js`;
        const line = JSON.stringify(`${path}\n`);
        put(
          root,
          path,
          `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(ran)}, ${line});\n`,
        );
        tests.push(path);
      }
    }
    const repository = openRepository(root);
    const shares: string[][] = [];
    for (const index of [1, 2, 3]) {
      put(root, "ran", "");
      const report = new Report();
      await testTools(repository, report, { index, total: 3 });
      assert.deepEqual(report.problems, []);
      shares.push(readFileSync(ran, "utf8").trim().split("\n"));
    }
    assert.deepEqual(new Set(shares.flat()), new Set(tests));
    assert.equal(shares.flat().length, tests.length);
    for (const [name, spread] of [
      ["libraries/kites", 3],
      ["libraries/wind", 1],
      ["tools/anchor", 3],
    ] as const) {
      const holding = shares.filter((share) => share.some((path) => path.startsWith(name)));
      assert.equal(holding.length, spread, name);
    }
    assert.deepEqual(
      readTimes(root),
      {},
      "the time of a share says nothing about the whole module",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const workflow = readFileSync(join(house, ".github/workflows/_ci.yml"), "utf8");
function pathsOfFilter(name: string): string[] {
  const lines = workflow.split("\n").map((line) => line.trim());
  const below = lines.slice(lines.indexOf(`${name}:`) + 1);
  return below.slice(
    0,
    below.findIndex((line) => line === "" || line.endsWith(":")),
  );
}

test("a change in anything that a clean copy holds tests the modules again", () => {
  const paths = pathsOfFilter("code");
  for (const folder of parentFoldersOf(readSettings(house))) {
    assert.ok(paths.includes(`${folder}/**`), `${folder}/** is not in: ${paths.join(" ")}`);
  }
});

test("a change in the settings of the linter tests the modules and the servers again", () => {
  for (const filter of ["code", "servers"]) {
    const paths = pathsOfFilter(filter);
    assert.ok(paths.includes(settingsFile), `${filter} names only: ${paths.join(" ")}`);
  }
});

test("a change in the rules for types checks the types again", () => {
  const { extends: base } = JSON.parse(readFileSync(join(house, "tsconfig.json"), "utf8"));
  const list = "shared-files.json";
  const { homes } = JSON.parse(readFileSync(join(house, list), "utf8"));
  const fetched = homes.flatMap(({ to, paths }: { to: string; paths: string[] }) =>
    paths.map((path) => join(to, path)),
  );
  assert.ok(fetched.includes(join(base)), `${base} is not in: ${fetched.join(" ")}`);
  const paths = pathsOfFilter("code");
  assert.ok(paths.includes(list), `${list} is not in: ${paths.join(" ")}`);
});

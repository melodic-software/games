import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { extname, join } from "node:path";
import test from "node:test";

import { house } from "./repository.ts";
import { askGit, run } from "./run.ts";
import { Selection } from "./selection.ts";
import { settingsFile } from "./settings.ts";
import {
  addCommand,
  addLibraryWithPicture,
  addTool,
  addWholeTool,
  commit,
  merge,
  put,
  tryRules,
} from "./try-rules.ts";

const claim = "export const usualPort = 4730;\n";
const { good, refuses, workshop } = tryRules((root) => {
  addLibraryWithPicture(root, "kites");
  addTool(root, "counting");
  addWholeTool(root, "waving");
  addTool(root, "design-system");
  put(root, "libraries/design-system/browser/theme/tokens.css", ":root { --space: 1em; }\n");
  put(root, "libraries/kites/browser/page.css", "p { margin: var(--space); }\n");
  put(root, "libraries/kites/browser/wind.ts", claim);
  put(
    root,
    "libraries/kites/browser/guard.ts",
    "export const guard = (page: Page) =>\n  page.addInitScript(() => {\n    Element.prototype.requestPointerLock = () => Promise.resolve();\n  });\n",
  );
  put(
    root,
    "libraries/kites/node/drive.ts",
    "export const drive = (browser: Browser) => browser.launch();\n",
  );
  put(root, "libraries/kites/browser/first.ts", 'import "./second.ts";\n');
  put(root, "libraries/kites/browser/second.ts", 'import "#back";\n');
  merge(root, "libraries/kites/package.json", { imports: { "#back": "./browser/height.ts" } });
  addCommand(root);
  merge(root, "libraries/waving/schemas/wave.schema.json", {
    properties: { height: { type: "number" }, crest: { $ref: "#/$defs/crest" } },
    $defs: { crest: { title: "Crest", type: "object" } },
  });
  put(root, "libraries/counting/schemas/total.schema.json", {
    type: "object",
    properties: { part: { $ref: "count.schema.json" } },
  });
  put(root, "libraries/counting/schemas/total.example.json", { part: { count: 3 } });
});

const kites = "libraries/kites";
const waving = "libraries/waving";
refuses(
  "a commit that deletes a picture that an untouched file names",
  /index\.ts uses \.\/art\/light\.svg, which is not here/,
  (root) => {
    rmSync(join(root, `${kites}/browser/art/light.svg`));
    rmSync(join(root, `${kites}/browser/art/light.svg.license`));
  },
);
refuses("a commit that deletes only a picture", /describes a file that is gone/, (root) =>
  rmSync(join(root, `${kites}/browser/art/light.svg`)),
);
refuses("a commit that deletes only a record", /does not say who made it/, (root) =>
  rmSync(join(root, `${kites}/browser/art/light.svg.license`)),
);
refuses(
  "a commit that deletes a shared style variable that an untouched module uses",
  /kites\/browser\/page\.css:1 uses --space/,
  (root) => put(root, "libraries/design-system/browser/theme/tokens.css", ":root { }\n"),
);
refuses("a port that an untouched module claims", /claims port 4730.*wind\.ts:1/, (root) =>
  put(root, "libraries/counting/core/relay.ts", claim),
);
refuses("a circle that one changed file closes", /imports itself: .*first\.ts/, (root) =>
  put(root, `${kites}/browser/second.ts`, 'import "./first.ts";\n'),
);
refuses("a circle that only package.json closes", /imports itself/, (root) =>
  merge(root, `${kites}/package.json`, { imports: { "#back": "./browser/first.ts" } }),
);
refuses(
  "a schema that an untouched example no longer fits",
  /total\.example\.json "part" needs "size"/,
  (root) => merge(root, "libraries/counting/schemas/count.schema.json", { required: ["size"] }),
);
refuses("a schema without its example", /count\.schema\.json has no example/, (root) =>
  rmSync(join(root, "libraries/counting/schemas/count.example.json")),
);
refuses(
  "a schema whose untouched types are old",
  /generated\/wave\.ts does not match what it is made from/,
  (root) =>
    merge(root, `${waving}/schemas/wave.schema.json`, {
      properties: { height: { type: "number" }, width: { type: "number" } },
      $defs: undefined,
    }),
);
refuses(
  "untouched types that lack one that a file begins to import",
  /generated\/wave\.ts does not match what it is made from/,
  (root) =>
    put(
      root,
      `${waving}/commands/crest.ts`,
      'import type { Crest } from "../core/generated/wave.ts";\n\nexport const crest: Crest = {};\n',
    ),
);
refuses(
  "types that nothing imports any more",
  /generated\/wave\.ts is made from a format that is gone, or no file imports it/,
  (root) => put(root, `${waving}/commands/wave.ts`, "export const wave = 1;\n"),
);
refuses(
  "a guard of a browser that is no longer in the package of an untouched file",
  /kites\/node\/drive\.ts automates a browser without guarding/,
  (root) => put(root, `${kites}/browser/package.json`, { name: "@melodic-software/guard" }),
);
refuses(
  "a module without an entry point that another one begins to use",
  /timing\/package\.json is used by libraries\/kites, and has no entry point/,
  (root) =>
    merge(root, `${kites}/package.json`, { dependencies: { "@melodic-software/timing": "*" } }),
);

test("a selection holds what it names and the record beside it, and nothing else", () => {
  const selection = new Selection(["a/wing.png", "b/sail.png.license", "c/mast.ts"]);
  const asked = ["a/wing.png.license", "b/sail.png", "c/mast.ts", "c/mast", "a/wing"];
  assert.deepEqual(
    asked.filter((path) => selection.includes(path)),
    ["a/wing.png.license", "b/sail.png", "c/mast.ts"],
  );
  assert.ok(selection.includesPartOf("a"));
  assert.ok(!selection.includesPartOf("c/mas"));
  assert.ok(!new Selection([]).includesSome(() => true));
  assert.ok(Selection.everything.includes("anything"));
});

function plantCommit() {
  const root = mkdtempSync(join(workshop, "staged-"));
  cpSync(good, root, { recursive: true });
  put(root, "package.json", { name: "@melodic-software/try" });
  commit(root);
  return {
    root,
    stage: (...paths: string[]) => askGit(root, "add", "--", ...paths),
    look: () => {
      const command = join(house, "tools/repository-linter/commands/check.ts");
      const words = [command, "--files-only", "--before-commit", "--root", root];
      const { status, output, errors } = run("node", words, { cwd: house });
      return { status, output: `${output}${errors}` };
    },
  };
}
const fault = "libraries/counting/core/utils.ts";
const notTouched =
  /^ {2}What this commit does not touch\. Without --before-commit,.*\n {4}\d+ files$/m;

test("the commit hook refuses a staged fault", () => {
  const { root, stage, look } = plantCommit();
  put(root, fault, "export {};\n");
  stage(fault);
  const { status, output } = look();
  assert.match(output, /utils\.ts\n {2}has "utils" in its name/);
  assert.equal(status, 1);
});

test("the commit hook says that it left out what is not staged, and calls none of it good", () => {
  const { root, stage, look } = plantCommit();
  put(root, fault, "export {};\n");
  put(root, "libraries/counting/core/sum.ts", "export const sum = 1;\n");
  stage("libraries/counting/core/sum.ts");
  const { status, output } = look();
  assert.equal(status, 0);
  assert.match(output, / 1 of \d+ files looked at$/m);
  assert.match(output, notTouched);
  assert.match(output, /^ {2}Whether anything is unused, and what earlier commits hold\./m);
});

test("a file that is staged in another version than the one on disk is named", () => {
  const { root, stage, look } = plantCommit();
  const paths = ["libraries/counting/core/sum.ts", "libraries/counting/core/rest.ts"];
  for (const path of paths) {
    put(root, path, "export const sum = 1;\n");
  }
  stage(...paths);
  put(root, "libraries/counting/core/sum.ts", "export const sum = 2;\n");
  rmSync(join(root, "libraries/counting/core/rest.ts"));
  const { output } = look();
  assert.match(
    output,
    /What is staged\. The file on disk is another version\..*\n.*rest\.ts, .*sum\.ts$/m,
  );
});

for (const beside of ["alone", "with the settings"]) {
  test(`a picture that is not staged does not count as there, for code staged ${beside}`, () => {
    const { root, stage, look } = plantCommit();
    put(root, `${kites}/browser/dark.ts`, 'export const dark = "./art/dark.svg";\n');
    put(root, `${kites}/browser/art/dark.svg`, "<svg />\n");
    stage(`${kites}/browser/dark.ts`);
    if (beside === "with the settings") {
      merge(root, settingsFile, { rules: { naming: { forbiddenWords: ["storm"] } } });
      stage(settingsFile);
    }
    const { status, output } = look();
    assert.match(output, /dark\.ts\n {2}uses \.\/art\/dark\.svg, which is not here/);
    assert.equal(status, 1);
  });
}

test("a file that changed on disk only is named when every file is looked at", () => {
  const { root, stage, look } = plantCommit();
  merge(root, settingsFile, { rules: { naming: { forbiddenWords: ["storm"] } } });
  stage(settingsFile);
  put(root, `${kites}/browser/second.ts`, "export const second = 2;\n");
  const { output } = look();
  assert.match(output, /The file on disk is another version\..*\n.*kites\/browser\/second\.ts$/m);
});

test("changed settings are held against every file", () => {
  const { root, stage, look } = plantCommit();
  merge(root, settingsFile, { rules: { naming: { forbiddenWords: ["wind"] } } });
  stage(settingsFile);
  const { status, output } = look();
  assert.match(output, /kites\/browser\/wind\.ts\n {2}has "wind" in its name/);
  assert.doesNotMatch(output, notTouched);
  assert.equal(status, 1);
});

const settingsOnDisk = /^ {2}What the staged settings say\..*\n {4}repository-linter\.json$/m;

test("settings that are not staged are named, because they decided every rule", () => {
  const { root, stage, look } = plantCommit();
  merge(root, settingsFile, { rules: { naming: { forbiddenWords: ["storm"] } } });
  put(root, fault, "export {};\n");
  stage(fault);
  const { status, output } = look();
  assert.match(output, settingsOnDisk);
  assert.equal(status, 0);
});

test("settings that Git does not hold are named", () => {
  const { root, look } = plantCommit();
  askGit(root, "rm", "--cached", "--quiet", "--", settingsFile);
  assert.match(look().output, settingsOnDisk);
});

test("a record whose picture is not staged is refused", () => {
  const { root, stage, look } = plantCommit();
  put(root, `${kites}/browser/art/dark.svg`, "<svg />\n");
  put(root, `${kites}/browser/art/dark.svg.license`, "madeWith: a pen\n");
  stage(`${kites}/browser/art/dark.svg.license`);
  const { status, output } = look();
  assert.match(output, /dark\.svg\.license\n {2}describes a file that is gone/);
  assert.equal(status, 1);
});

test("an untouched module.json that lacks a field is named", () => {
  const { root, stage, look } = plantCommit();
  put(root, `${waving}/module.json`, {});
  put(root, `${kites}/browser/second.ts`, "export const second = 2;\n");
  stage(`${kites}/browser/second.ts`);
  const { status, output } = look();
  assert.match(output, /waving\/module\.json.*\n? *.*"pieces"/);
  assert.match(output, /^ {2}What Git holds\..*\n {4}libraries\/waving\/module\.json$/m);
  assert.doesNotMatch(output, /TypeError/);
  assert.equal(status, 1);
});

test("an untouched file that differs or is missing on disk is named", () => {
  const { root, stage, look } = plantCommit();
  put(root, "package-lock.json", { packages: {} });
  commit(root);
  put(root, "package-lock.json", { packages: { "node_modules/sail": {} } });
  rmSync(join(root, `${kites}/browser/first.ts`));
  put(root, `${kites}/browser/second.ts`, "export const second = 2;\n");
  stage(`${kites}/browser/second.ts`);
  const named = /^ {2}What Git holds\..*\n {4}(.+)$/m.exec(look().output)?.[1];
  assert.deepEqual(named?.split(", ").sort(), [`${kites}/browser/first.ts`, "package-lock.json"]);
});

const contentOf = (path: string) =>
  ({
    ".json": { page: 4730 },
    ".ts": 'import type { Wave } from "../core/generated/wave.ts";\n\nexport type Crest = Wave;\n',
  })[extname(path)] ?? "\n";
const readBy = {
  [`${kites}/browser/second.ts`]: [
    "package.json",
    "package-lock.json",
    `${kites}/package.json`,
    `${waving}/module.json`,
  ],
  [`${kites}/browser/page.css`]: ["libraries/design-system/browser/theme/colors.json"],
  "libraries/counting/ports.json": [`${kites}/ports.json`],
  [`${waving}/schemas/wave.example.json`]: [`${waving}/schemas/wave.schema.json`],
  [`${waving}/commands/crest.ts`]: [`${waving}/schemas/wave.schema.json`],
};
for (const [staged, others] of Object.entries(readBy)) {
  for (const path of others) {
    test(`an untouched ${path} that is broken is named in a commit of ${staged}`, () => {
      const { root, stage, look } = plantCommit();
      put(root, path, "{");
      commit(root);
      put(root, staged, contentOf(staged));
      stage(staged);
      const { status, output } = look();
      assert.match(output, new RegExp(`^${RegExp.escape(path)}\\n {2}is not valid JSON`, "m"));
      assert.equal(status, 1);
    });
  }
}

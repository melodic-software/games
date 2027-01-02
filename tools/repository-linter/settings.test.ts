import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";

import { rulesAfterLayout } from "./inspect.ts";
import { house } from "./repository.ts";
import { run } from "./run.ts";
import schema from "./schemas/settings.schema.json" with { type: "json" };
import { readSettings, settingsFile } from "./settings.ts";
import { commit, merge, put, tryRules } from "./try-rules.ts";

const shallow = "a/kites";
const deep = "b/c/lamps";

function addModule(root: string, folder: string): void {
  put(root, `${folder}/module.json`, {
    summary: "Shines",
    useWhen: ["It is dark"],
    targets: { typescript: { test: ["node", "--test"] } },
  });
  put(root, `${folder}/package.json`, {
    name: `@melodic-software/${folder.split("/").at(-1)}`,
    exports: "./src/index.ts",
  });
  put(root, `${folder}/src/index.ts`, "export const height = 3;\n");
}

const otherSettings = {
  modules: ["a/*", "b/c/*"],
  sourceSets: ["src"],
  vendorDirectories: ["third-party"],
  root: { allowedDirectories: [], allowedFiles: ["*.json"] },
  rules: {
    "module-boundaries": "off",
    naming: { forbiddenWords: ["stuff"] },
    "file-size": { maxMegabytes: 1 },
  },
};
const { accepts, refuses, good, workshop, inspectAfter, reportAfter } = tryRules((root) => {
  addModule(root, shallow);
  addModule(root, deep);
  put(root, settingsFile, otherSettings);
});

accepts("a repository with other folders, which its settings name", () => {});

interface Fault {
  readonly finding: RegExp;
  readonly plant: (root: string) => void;
  readonly settingsWithoutIt?: object;
}
const onlyShallowModules = {
  modules: ["a/*"],
  root: { allowedDirectories: ["b"], allowedFiles: ["*.json"] },
};
const faults: Record<string, Fault> = {
  layout: {
    finding: /^b\/c\/loose\/ has no module\.json/m,
    plant: (root) => put(root, "b/c/loose/src/index.ts", ""),
  },
  modules: {
    finding: /^b\/c\/lamps\/shaders is not named in b\/c\/lamps\/module\.json/m,
    plant: (root) => put(root, `${deep}/shaders/glow.frag`, "void main() {}\n"),
  },
  "package-exports": {
    finding:
      /^b\/c\/lamps\/package\.json has another entry point.*Write "exports": "\.\/src\/index\.ts"/m,
    plant: (root) => merge(root, `${deep}/package.json`, { exports: "./core/index.ts" }),
  },
  "style-variables": {
    finding: /^b\/c\/lamps\/src\/page\.css:1 uses --missing/m,
    plant: (root) => put(root, `${deep}/src/page.css`, "a { color: var(--missing); }\n"),
  },
  generated: {
    finding: /^b\/c\/lamps\/src\/generated\/glow\.ts does not match what it is made from/m,
    plant: (root) => {
      put(root, `${deep}/schemas/glow.schema.json`, { title: "Glow", type: "object" });
      put(root, `${deep}/schemas/examples/glow.example.json`, {});
      put(root, `${deep}/src/glow.ts`, 'export type { Glow } from "./generated/glow.ts";\n');
    },
  },
  schemas: {
    finding: /^b\/c\/lamps\/module\.json It needs "useWhen"/m,
    plant: (root) => merge(root, `${deep}/module.json`, { useWhen: undefined }),
  },
  ports: {
    finding:
      /^a\/kites\/src\/port\.ts:1 claims port 4730, as b\/c\/lamps\/src\/glass\/port\.ts:1 does/m,
    plant: (root) => {
      put(root, `${shallow}/src/port.ts`, "export const port = 4730;\n");
      put(root, `${deep}/src/glass/port.ts`, "export const port = 4730;\n");
      put(root, `${deep}/src/glass/LICENSE`, "MIT\n");
    },
    settingsWithoutIt: { vendorDirectories: ["glass"] },
  },
};
for (const [name, { finding, plant, settingsWithoutIt = onlyShallowModules }] of Object.entries(
  faults,
)) {
  refuses(`a fault for ${name} where only the settings say that it is one`, finding, plant);
  test(`every rule runs and finds nothing when other settings cover the fault for ${name}`, async () => {
    const found = await inspectAfter((root) => {
      plant(root);
      merge(root, settingsFile, settingsWithoutIt);
    });
    assert.equal(found, "");
  });
}

test("a repository without its settings stops the linter", async () => {
  const withoutSettings = inspectAfter((root) => rmSync(join(root, settingsFile)));
  await assert.rejects(withoutSettings, /^Error: repository-linter\.json: The file is missing/);
});

refuses(
  "a word that only these settings forbid",
  /^a\/kites\/src\/stuff\.ts has "stuff"/m,
  (root) => put(root, `${shallow}/src/stuff.ts`, ""),
);
refuses("a file above the limit of these settings", /is 2\.0 MB, and the limit is 1 MB/, (root) =>
  put(root, `${deep}/src/large.txt`, "a\n".repeat(1_000_000)),
);
accepts("names that these settings do not forbid, in code that others wrote", (root) => {
  put(root, `${shallow}/src/utils.ts`, "");
  put(root, `${shallow}/src/third-party/knot/stuff.ts`, "");
  put(root, `${shallow}/src/third-party/knot/LICENSE`, "MIT\n");
});
accepts("what only a rule would refuse that the settings turn off", (root) =>
  put(root, `${shallow}/src/borrowed.ts`, 'import "../../boats/index.ts";\n'),
);

refuses(
  "code without a license in a folder whose name has signs of a pattern",
  /^a\/kites\/src\/c\+\+\/knot\.js was written by somebody else/m,
  (root) => {
    merge(root, settingsFile, { vendorDirectories: ["c++"] });
    put(root, `${shallow}/src/c++/knot.js`, "export const knot = 1;\n");
  },
);
test("a rule that is off is named among what was not checked", async () => {
  const { gaps } = await reportAfter((root) =>
    merge(root, settingsFile, { rules: { ports: "off", "dead-code": "off" } }),
  );
  assert.deepEqual(
    [...gaps.keys()].filter((why) => why.startsWith("The rule")),
    ["ports", "dead-code"].map((name) => `The rule ${name}. repository-linter.json turns it off`),
  );
});

const withRules = (rules: object) => (root: string) => merge(root, settingsFile, { rules });
refuses(
  "a suffix, a word and a large file where the settings name no rule",
  /^a\/kites\/src\/utils\.ts has "utils"[\s\S]*calls something rowData[\s\S]*the limit is 10 MB/m,
  (root) => {
    merge(root, settingsFile, { rules: undefined });
    put(root, `${shallow}/src/utils.ts`, "export const rowData = 1;\n");
    put(root, `${shallow}/src/large.txt`, "a\n".repeat(6_000_000));
  },
);
accepts("the same where the settings turn both rules off, also in a commit", (root) => {
  withRules({ naming: "off", "file-size": "off" })(root);
  put(root, `${shallow}/src/utils.ts`, "export const rowData = 1;\n");
  put(root, `${shallow}/src/large.txt`, "a\n".repeat(6_000_000));
  commit(root);
  put(root, `${shallow}/src/large.txt`, "a\n");
});

const asksForSail = (root: string): void =>
  merge(root, `${deep}/package.json`, { dependencies: { "@melodic-software/sail": "*" } });
refuses(
  "a package that is no workspace",
  /asks for @melodic-software\/sail, which is no/,
  (root) => {
    put(root, "package.json", { workspaces: ["a/*"] });
    asksForSail(root);
  },
);
for (const workspaces of [
  ["./boats/*"],
  ["boats/sail/"],
  { packages: ["boats/*"] },
  ["{boats,harbors}/*"],
  ["{boats/sail,harbors}"],
  ["*/sail"],
  ["boats/*", "!boats/mast"],
]) {
  accepts(`a folder and a package that only ${JSON.stringify(workspaces)} names`, (root) => {
    put(root, "package.json", { workspaces });
    put(root, "boats/sail/package.json", { name: "@melodic-software/sail" });
    asksForSail(root);
  });
}

refuses(
  "a folder that no pattern of the workspaces names",
  /^oars\/ is not a folder this repository knows\. Known: a, b, boats\. /m,
  (root) => {
    put(root, "package.json", { workspaces: ["{boats,harbors}/*", "!boats/mast"] });
    put(root, "boats/sail/package.json", { name: "@melodic-software/sail" });
    put(root, "oars/blade/package.json", { name: "@melodic-software/blade" });
  },
);

function useSharedParent(root: string): void {
  merge(root, settingsFile, { modules: ["a/shared/*", "b/c/*"], rules: undefined });
  rmSync(join(root, shallow), { recursive: true });
  addModule(root, "a/shared/cards");
}
accepts("a forbidden word in a parent folder that the settings name", useSharedParent);
for (const path of ["a/shared/utils", "a/shared/cards/src/shared"]) {
  refuses(
    `the same word below that parent folder, in ${path}`,
    new RegExp(`^${path} has "`, "m"),
    (root) => {
      useSharedParent(root);
      addModule(root, "a/shared/utils");
      put(root, "a/shared/cards/src/shared/edge.ts", "export const edge = 1;\n");
    },
  );
}

const wrongSettings: Record<string, [change: object, message: RegExp]> = {
  "a key that is no setting": [
    { speedLimit: 3 },
    /^repository-linter\.json: "speedLimit" is not a setting\. Fix: Correct the name.*sourceSets.*rules\.$/,
  ],
  "a folder that does not exist": [
    { modules: ["a/*", "b/d/*"] },
    /^repository-linter\.json: "modules" names b\/d, which is not a folder here\. Fix: Correct/,
  ],
  "a rule that does not exist": [
    { rules: { layuot: "off" } },
    /^repository-linter\.json: "rules\/layuot" is not a setting\. Fix: .*What can stand here: .*naming/,
  ],
  "options for a rule that has none": [
    { rules: { ports: { lowest: 3 } } },
    /^repository-linter\.json: "rules\/ports" is \{"lowest":3\}, and this rule has no options\. Fix: Write "off"/,
  ],
  "a word for a rule that is not off": [
    { rules: { naming: "on" } },
    /^repository-linter\.json: "rules\/naming" is "on".*Fix: Write "off", or an object with any of: forbiddenWords, forbiddenSuffixes\.$/,
  ],
  "a word for all rules": [
    { rules: "off" },
    /^repository-linter\.json: "rules" is "off", and must be object\. Fix: Write an object with any of: /,
  ],
  "no source set": [
    { sourceSets: [] },
    /^repository-linter\.json: "sourceSets" is \[\], and must NOT have fewer than 1 items\. Fix: Follow/,
  ],
  "a wrong option": [
    { rules: { "file-size": { maxMegabytes: 0 } } },
    /^repository-linter\.json: "rules\/file-size\/maxMegabytes" is 0, and must be > 0\. Fix: Follow/,
  ],
  "a folder of modules without its star": [
    { modules: ["a"] },
    /^repository-linter\.json: "modules\/0" is "a", and must match pattern .*Fix: Follow/,
  ],
  "a setting that is left out": [
    { root: { allowedDirectories: [] } },
    /^repository-linter\.json: "root\/allowedFiles" is missing\. Fix: Add it\. Patterns of the files/,
  ],
};
const reasons = {
  layout: "the others trust it",
  schemas: "the others trust it",
  assets: "what is published cannot be taken back",
  history: "what is published cannot be taken back",
  "private-words": "what is published cannot be taken back",
  publishing: "what is published cannot be taken back",
  packages: "a stranger's package could run its code on your computer",
};
for (const [name, reason] of Object.entries(reasons)) {
  wrongSettings[`${name} turned off`] = [
    { rules: { [name]: "off" } },
    new RegExp(
      `^repository-linter\\.json: "rules/${name}" cannot be set\\. .* always runs, because ${reason}\\. Fix: Take it out\\.$`,
    ),
  ];
}
function copyWith(change: object): string {
  const root = mkdtempSync(join(workshop, "settings-"));
  cpSync(good, root, { recursive: true });
  merge(root, settingsFile, change);
  return root;
}
for (const [name, [change, message]] of Object.entries(wrongSettings)) {
  test(`settings with ${name} stop the linter`, () => {
    const root = copyWith(change);
    assert.throws(() => readSettings(root), { message });
  });
}

test("the real command stops at wrong settings, before it looks at a file", () => {
  const root = copyWith({ rules: { layuot: "off" } });
  const command = join(house, "tools/repository-linter/commands/check.ts");
  const { status, output, errors } = run("node", [command, "--files-only", "--root", root], {
    cwd: house,
  });
  assert.equal(status, 2);
  assert.equal(output, "");
  assert.match(errors, /^repository-linter\.json: "rules\/layuot" is not a setting/);
});

test("the real command runs the knip of another folder only when it is asked to", () => {
  const root = copyWith({});
  put(root, "node_modules/knip/bin/knip.js", 'require("node:fs").writeFileSync("ran", "");\n');
  const command = join(house, "tools/repository-linter/commands/check.ts");
  const look = (...more: string[]): string =>
    run("node", [command, "--files-only", "--root", root, ...more], { cwd: house }).output;
  assert.match(look(), /NOT CHECKED\n[\s\S]*unused[\s\S]*add: --dead-code/);
  assert.equal(existsSync(join(root, "ran")), false);
  assert.doesNotMatch(look("--dead-code"), /add: --dead-code/);
  assert.equal(existsSync(join(root, "ran")), true);
});

refuses(
  "a loose file in a module, and names the source sets of these settings",
  /^b\/c\/lamps\/notes\.txt lies loose in a module\. Move it into .*, such as src, or one named/m,
  (root) => put(root, `${deep}/notes.txt`, "Dim\n"),
);
refuses(
  "a file beside a nested folder of modules",
  /^b\/stray\.ts lies in no folder that this repository knows\. Known: a, b\/c\. /m,
  (root) => put(root, "b/stray.ts", ""),
);

test("the schema knows every rule, every rule is run, and no other name is known", () => {
  const known = new Set(Object.keys(schema.properties.rules.properties));
  const ofFiles = readdirSync(join(import.meta.dirname, "rules"))
    .filter((file) => !file.endsWith(".test.ts"))
    .map((file) => basename(file, ".ts"));
  const run = [...rulesAfterLayout.map(([name]) => name), "dead-code", "layout", "schemas"];
  assert.deepEqual(new Set(ofFiles), known);
  assert.deepEqual(new Set(run), known);
});

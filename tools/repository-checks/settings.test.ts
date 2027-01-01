import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { checksAfterLayout } from "./inspect.ts";
import { house } from "./repository.ts";
import { run } from "./run.ts";
import schema from "./schemas/settings.schema.json" with { type: "json" };
import { readSettings, settingsFile } from "./settings.ts";
import { merge, put, tryChecks, useOwnSettings } from "./try-checks.ts";

const shallow = "a/kites";
const deep = "b/c/lamps";

function addPart(root: string, folder: string): void {
  put(root, `${folder}/module.json`, {
    summary: "Shines",
    useWhen: ["It is dark"],
    pieces: { typescript: { test: ["node", "--test"] } },
  });
  put(root, `${folder}/package.json`, {
    name: `@melodic-software/${folder.split("/").at(-1)}`,
    exports: "./src/index.ts",
  });
  put(root, `${folder}/src/index.ts`, "export const height = 3;\n");
}

/** A repository that has nothing in common with this one but the kinds of its parts. */
const { accepts, refuses, good, workshop, inspectAfter } = tryChecks((root) => {
  addPart(root, shallow);
  addPart(root, deep);
  put(root, settingsFile, {
    parts: ["a/*", "b/c/*"],
    rootFolders: [],
    rootFiles: ["*.json"],
    foldersOfPackages: ["src"],
    checks: ["schemas", "layout", "modules", "package-exports", "ports", "assets"],
    wordsBannedInNames: ["stuff"],
    foldersForCodeOthersWrote: ["third-party"],
    largestFileMegabytes: 1,
  });
});

accepts("a repository with other folders, which its settings name", () => {});

const faults: Record<string, { finding: RegExp; plant: (root: string) => void }> = {
  layout: {
    finding: /^b\/c\/loose\/ has no module\.json/m,
    plant: (root) => put(root, "b/c/loose/src/index.ts", ""),
  },
  modules: {
    finding: /^b\/c\/lamps\/shaders is not named in b\/c\/lamps\/module\.json/m,
    plant: (root) => put(root, `${deep}/shaders/glow.frag`, "void main() {}\n"),
  },
  "package-exports": {
    finding: /^b\/c\/lamps\/package\.json has another door.*Write "exports": "\.\/src\/index\.ts"/m,
    plant: (root) => merge(root, `${deep}/package.json`, { exports: "./core/index.ts" }),
  },
  schemas: {
    finding: /^b\/c\/lamps\/module\.json It needs "useWhen"/m,
    plant: (root) => merge(root, `${deep}/module.json`, { useWhen: undefined }),
  },
  ports: {
    finding: /^a\/kites\/src\/port\.ts:1 claims port 4730, as b\/c\/lamps\/src\/port\.ts:1 does/m,
    plant: (root) => {
      put(root, `${shallow}/src/port.ts`, "export const port = 4730;\n");
      put(root, `${deep}/src/port.ts`, "export const port = 4730;\n");
    },
  },
};
for (const [name, { finding, plant }] of Object.entries(faults)) {
  refuses(`a fault for ${name} in folders that only the settings name`, finding, plant);
  test(`without its settings, no fault for ${name} is found`, async () => {
    const withoutSettings = inspectAfter((root) => {
      plant(root);
      rmSync(join(root, settingsFile));
    });
    await assert.rejects(withoutSettings, /^Error: repository-checks\.json: The file is missing/);
    const withSettingsOfAnother = await inspectAfter((root) => {
      plant(root);
      useOwnSettings(root);
    });
    assert.doesNotMatch(withSettingsOfAnother, finding);
    assert.match(withSettingsOfAnother, /b\/ is not a folder this repository knows/);
  });
}

refuses("a word that only these settings ban", /^a\/kites\/src\/stuff\.ts has "stuff"/m, (root) =>
  put(root, `${shallow}/src/stuff.ts`, ""),
);
refuses("a file above the limit of these settings", /is 2\.0 MB, and the limit is 1 MB/, (root) =>
  put(root, `${deep}/src/large.txt`, "a\n".repeat(1_000_000)),
);
accepts("names that these settings do not ban, in code that others wrote", (root) => {
  put(root, `${shallow}/src/utils.ts`, "");
  put(root, `${shallow}/src/third-party/stuff.ts`, "");
});
accepts("what only a check would refuse that the settings leave out", (root) =>
  put(root, `${shallow}/src/borrowed.ts`, 'import "../../../b/c/lamps/src/index.ts";\n'),
);

const wrongSettings: Record<string, [change: object, message: RegExp]> = {
  "a key that is no setting": [
    { largestFile: 3 },
    /^repository-checks\.json: "largestFile" is not a setting\. Fix: Correct the name.*largestFileMegabytes\.$/,
  ],
  "a folder that does not exist": [
    { parts: ["a/*", "b/d/*"] },
    /^repository-checks\.json: "parts" names b\/d, which is not a folder here\. Fix: Correct/,
  ],
  "a check that does not exist": [
    { checks: ["layout", "layuot"] },
    /^repository-checks\.json: "checks\/1" is "layuot", which is not known\. Fix: Use one of: .*layout/,
  ],
  "a folder of parts without its star": [
    { parts: ["a"] },
    /^repository-checks\.json: "parts\/0" is "a", and must match pattern .*Fix: Follow/,
  ],
  "a setting that is left out": [
    { rootFiles: undefined },
    /^repository-checks\.json: "rootFiles" is missing\. Fix: Add it\. Patterns of the files/,
  ],
};
function copyWith(change: object): string {
  const root = mkdtempSync(join(workshop, "settings-"));
  cpSync(good, root, { recursive: true });
  merge(root, settingsFile, change);
  return root;
}
for (const [name, [change, message]] of Object.entries(wrongSettings)) {
  test(`settings with ${name} stop the checks`, () => {
    const root = copyWith(change);
    assert.throws(() => readSettings(root), { message });
  });
}

test("the real command stops at wrong settings, before it looks at a file", () => {
  const root = copyWith({ checks: ["layuot"] });
  const command = join(house, "tools/repository-checks/commands/check.ts");
  const { status, output, errors } = run("node", [command, "--files-only", "--root", root], {
    cwd: house,
  });
  assert.equal(status, 2);
  assert.equal(output, "");
  assert.match(errors, /^repository-checks\.json: "checks\/0" is "layuot"/);
});

test("the settings can name every check, and no other", () => {
  const names = [...Object.keys(checksAfterLayout), "dead-code", "layout", "schemas"];
  assert.deepEqual(schema.properties.checks.items.enum, names.sort());
});

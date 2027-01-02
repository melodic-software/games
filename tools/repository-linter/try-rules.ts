import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import test, { after, before } from "node:test";

import { generate } from "./generate.ts";
import { inspect } from "./inspect.ts";
import { onlyTheBranch } from "./outgoing-commits.ts";
import { hiderFor } from "./private-words.ts";
import { type Problem, Report } from "./report.ts";
import {
  house,
  makeScratchFolder,
  type Opening,
  openRepository,
  type Repository,
  readText,
} from "./repository.ts";
import { askGit } from "./run.ts";
import { Selection } from "./selection.ts";
import { foldersNamedIn, readSettings, settingsFile } from "./settings.ts";

type Change = (root: string) => void | Promise<void>;

export function useOwnSettings(root: string): void {
  cpSync(join(house, settingsFile), join(root, settingsFile));
  for (const folder of foldersNamedIn(readSettings(house))) {
    mkdirSync(join(root, folder), { recursive: true });
  }
}

const onlyAtPush = / in commit [0-9a-f]{8}$|^The message of commit /;
const linesOf = (problems: readonly Problem[]): string[] =>
  problems
    .filter(({ where }) => !onlyAtPush.test(where))
    .map(({ where, what, fix }) => `${where} ${what}. ${fix}`)
    .toSorted();

/** Makes one good repository, and for each test a copy of it that is changed first. */
export function tryRules(
  makeGood: Change,
  check?: (repository: Repository, report: Report) => void,
) {
  const workshop = makeScratchFolder(house, "rules-");
  const good = join(workshop, "good");
  let goodTree = "";

  before(async () => {
    mkdirSync(good);
    askGit(good, "init", "--quiet");
    await makeGood(good);
    if (!existsSync(join(good, settingsFile))) {
      useOwnSettings(good);
    }
    await generate(good);
    writeLockFile(good);
    askGit(good, "add", "--all");
    goodTree = askGit(good, "write-tree").trim();
    askGit(good, "read-tree", "--empty");
  });
  after(() => {
    rmSync(workshop, { recursive: true, force: true });
  });

  async function look(root: string, opening: Opening = {}): Promise<Report> {
    const report = new Report(hiderFor(root));
    if (check) {
      check(openRepository(root, opening), report);
    } else {
      await inspect(root, report, opening);
    }
    return report;
  }

  async function lookAtStaged(root: string): Promise<Report | undefined> {
    askGit(root, "add", "--all");
    const changed = ["diff", "--cached", "--name-only", "--no-renames", "-z", goodTree];
    const paths = askGit(root, ...changed)
      .split("\0")
      .filter(Boolean);
    return paths.includes(settingsFile)
      ? undefined
      : look(root, { outgoing: onlyTheBranch(root), selection: new Selection(paths) });
  }

  async function reportAfter(change: Change): Promise<Report> {
    const root = mkdtempSync(join(workshop, "case-"));
    cpSync(good, root, { recursive: true });
    await change(root);
    const report = await look(root);
    const staged = await lookAtStaged(root);
    if (staged) {
      const sameWhenStaged = "a commit of this change is judged as the whole repository is";
      assert.deepEqual(linesOf(staged.problems), linesOf(report.problems), sameWhenStaged);
    }
    return report;
  }

  async function inspectAfter(spoil: Change): Promise<string> {
    const { problems } = await reportAfter(spoil);
    return problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
  }

  const refuses = (name: string, message: RegExp, spoil: Change): void => {
    test(name, async () => assert.match(await inspectAfter(spoil), message));
  };

  const accepts = (name: string, change: Change): void => {
    test(name, async () => {
      const problems = await inspectAfter(async (root) => {
        await change(root);
        await generate(root);
        writeLockFile(root);
      });
      assert.equal(problems, "");
    });
  };

  return { accepts, refuses, inspectAfter, reportAfter, good, workshop };
}

type Content = string | Buffer | object;

export function put(root: string, path: string, content: Content): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  const isReady = typeof content === "string" || Buffer.isBuffer(content);
  writeFileSync(join(root, path), isReady ? content : `${JSON.stringify(content, null, 2)}\n`);
}

export const change = (root: string, path: string, edit: (text: string) => string): void =>
  put(root, path, edit(readText(root, path)));

export const merge = (root: string, path: string, more: object): void =>
  put(root, path, { ...JSON.parse(readText(root, path)), ...more });

export function addTool(root: string, name: string): void {
  const folder = `libraries/${name}`;
  put(root, `${folder}/module.json`, {
    summary: "Counts",
    useWhen: ["You count"],
    provenBy: "A page of another repository",
    pieces: { typescript: { test: ["node", "--test"] } },
  });
  put(root, `${folder}/schemas/count.schema.json`, { type: "object", required: ["count"] });
  put(root, `${folder}/schemas/count.example.json`, { count: 3 });
  put(root, `${folder}/package.json`, {
    name: `@melodic-software/${name}`,
    exports: "./core/index.ts",
  });
  put(
    root,
    `${folder}/core/index.ts`,
    "export const next = (count: number): number => count + 1;\n",
  );
  put(
    root,
    `${folder}/core/count.test.ts`,
    'test("It lost count.", () => read("../schemas/count.example.json"));\n',
  );
}

const light =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" /></svg>\n';

/** A library whose code runs in a page and in a test, with a picture and its record. */
export function addLibraryWithPicture(root: string, name: string): string {
  const folder = `libraries/${name}`;
  put(root, `${folder}/module.json`, {
    summary: "Flies",
    useWhen: ["You fly"],
    pieces: { typescript: { test: ["node", "--test"] } },
  });
  put(root, `${folder}/package.json`, {
    name: `@melodic-software/${name}`,
    type: "module",
    exports: "./browser/index.ts",
  });
  put(root, `${folder}/browser/height.ts`, "export const height = 3;\n");
  put(
    root,
    `${folder}/browser/index.ts`,
    'export { height } from "./height.ts";\nexport const light = "./art/light.svg";\n',
  );
  put(
    root,
    `${folder}/browser/index.test.ts`,
    'import assert from "node:assert/strict";\nimport { existsSync } from "node:fs";\nimport test from "node:test";\n\nimport { height, light } from "./index.ts";\n\ntest("It fell.", () => {\n  assert.equal(height, 3);\n  assert.ok(existsSync(new URL(light, import.meta.url)), light);\n});\n',
  );
  put(root, `${folder}/browser/art/light.svg`, light);
  put(
    root,
    `${folder}/browser/art/light.svg.license`,
    `${[
      "SPDX-FileCopyrightText: Melodic Software",
      "SPDX-License-Identifier: MIT",
      "digitalSourceType: trainedAlgorithmicMedia",
      "madeWith: Written as text by an AI agent",
      "madeFrom: One circle, no other source",
      `sha256: ${createHash("sha256").update(light).digest("hex")}`,
    ].join("\n")}\n`,
  );
  return folder;
}

/** The same kind of tool as one package, whose folders only say where the code runs. */
export function addWholeTool(root: string, name: string): string {
  const folder = `libraries/${name}`;
  put(root, `${folder}/module.json`, {
    summary: "Waves",
    useWhen: ["You wave"],
    provenBy: "A page of another repository",
    pieces: { typescript: { test: ["node", "--test"] } },
  });
  put(root, `${folder}/package.json`, {
    name: `@melodic-software/${name}`,
    exports: "./core/index.ts",
  });
  put(root, `${folder}/schemas/wave.schema.json`, {
    title: "Wave",
    type: "object",
    required: ["height"],
    properties: { height: { type: "number" } },
  });
  put(root, `${folder}/schemas/examples/wave.example.json`, { height: 3 });
  put(root, `${folder}/core/index.ts`, "export const highest = 9;\n");
  put(root, `${folder}/node/read.ts`, 'export { highest } from "../core/index.ts";\n');
  put(
    root,
    `${folder}/commands/wave.ts`,
    'import type { Wave } from "../core/generated/wave.ts";\nimport { highest } from "../node/read.ts";\n\nexport const wave: Wave = { height: highest };\n',
  );
  put(
    root,
    `${folder}/commands/wave.test.ts`,
    'test("It sank.", () => read("../schemas/examples/wave.example.json"));\n',
  );
  return folder;
}

export function addCommand(root: string, manifest: object = {}): void {
  put(root, "tools/timing/module.json", {
    summary: "Times",
    useWhen: ["You time"],
    pieces: { command: { test: ["node", "--test"] } },
  });
  put(root, "tools/timing/package.json", { name: "@melodic-software/timing", ...manifest });
  put(root, "tools/timing/commands/clock.ts", "export const clock = 1;\n");
}

function writeLockFile(root: string): void {
  const packages = openRepository(root).packages.flatMap(({ folder, name, manifest }) => [
    [folder, manifest],
    [`node_modules/${name}`, { resolved: folder, link: true }],
  ]);
  put(root, "package-lock.json", { packages: Object.fromEntries(packages) });
}

export function commit(root: string, message = "feat: try"): void {
  askGit(root, "add", "--all");
  const author = ["-c", "user.name=Ada", "-c", "user.email=ada@example.com"];
  const quietly = ["--quiet", "--no-verify", "--no-gpg-sign"];
  askGit(root, ...author, "commit", ...quietly, "--message", message);
}

/** Runs the real command, and hands it what Git tells its push hook. */
export function checkBeforePush(root: string, told: string): string {
  put(root, ".git/told", told);
  const heard = join(root, ".git/heard");
  const words = [
    "tools/repository-linter/commands/check.ts",
    "--root",
    root,
    "--files-only",
    "--before-push",
  ];
  const [input, output] = [openSync(join(root, ".git/told"), "r"), openSync(heard, "w")];
  spawnSync(process.execPath, words, { cwd: house, stdio: [input, output, "inherit"] });
  closeSync(input);
  closeSync(output);
  return readFileSync(heard, "utf8");
}

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { inspect } from "../inspect.ts";
import { Report } from "../report.ts";
import { house } from "../repository.ts";
import { askGit, run } from "../run.ts";
import { put } from "../try-checks.ts";
import { preparePrivateRepository } from "./make-game.ts";

mkdirSync(join(house, ".work"), { recursive: true });
const inside = mkdtempSync(join(house, ".work", "new-game-"));
const outside = mkdtempSync(join(tmpdir(), "new-game-"));
askGit(inside, "init", "--quiet");
askGit(outside, "init", "--quiet");
after(() => {
  rmSync(inside, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const start = (...words: string[]) =>
  run("node", [join(house, "tools/repository-checks/create-game/create-game.ts"), ...words], {
    cwd: house,
  });
const harbor = ["games/harbor-for-this-test", "--engine", "godot"];

test("a game that may be sold starts in a private repository", async () => {
  const { status, output } = start(...harbor, "--may-be-sold", "yes", "--root", outside);
  assert.equal(status, 0);
  assert.match(output, /NOT CHECKED: Whether only you can read/);
  const report = new Report();
  await inspect(outside, report);
  assert.deepEqual(report.problems, []);
});

test("a repository that is made ready keeps what its .gitignore leaves out", () => {
  const root = mkdtempSync(join(outside, "kept-"));
  writeFileSync(join(root, ".gitignore"), "/.env\ndist/\n/private-notes/");
  preparePrivateRepository(root);
  const lines = readFileSync(join(root, ".gitignore"), "utf8").trimEnd().split("\n");
  assert.deepEqual(lines, ["/.env", "dist/", "/private-notes/", "node_modules", ".work/"]);
});

for (const [name, words, message] of [
  ["for sale, in this repository", ["--may-be-sold", "yes"], /Everybody can read this/],
  ["in a folder of this repository", ["--root", inside], /inside this repository or a copy/],
  ["in a folder without Git", ["--root", tmpdir()], /is no repository of its own/],
  ["without an answer", [], /Not sure counts as yes/],
] as const) {
  test(`a game ${name} is refused`, () => {
    const { status, errors } = start(...harbor, ...words);
    assert.equal(status, 2);
    assert.match(errors, message);
  });
}

test("a name that the checks would refuse is refused at once", () => {
  assert.match(start("games/rock-and-roll", "--engine", "godot").errors, /hides two ideas/);
});

test("a start command that holds the engine inside a word needs the engine too", () => {
  put(outside, "games/pier/game.json", {
    engine: "unity",
    engineVersion: "0",
    start: ["node", "--title={program}", "--version"],
  });
  const words = [
    join(house, "tools/repository-checks/commands/start-game.ts"),
    "games/pier",
    "--root",
    outside,
  ];
  const env = { ...process.env, ENGINE_UNITY: undefined };
  const { status, errors } = run("node", words, { cwd: house, env });
  assert.equal(status, 3);
  assert.match(errors, /Cannot start it: unity 0 is not on this computer/);
});

test("the browser starter starts, shows its count, and goes on", async (t) => {
  t.mock.method(Date, "now", () => 7);
  const asked: FrameRequestCallback[] = [];
  const count = { textContent: "" };
  const nothing = (): void => undefined;
  const pen = { fillRect: nothing, beginPath: nothing, arc: nothing, stroke: nothing };
  Object.assign(globalThis, {
    Image: class {},
    addEventListener: nothing,
    document: {
      querySelector: (name: string) => (name === "canvas" ? { getContext: () => pen } : count),
    },
    requestAnimationFrame: (frame: FrameRequestCallback) => asked.push(frame),
  });
  await import("./templates/browser/main.ts");
  asked.shift()?.(performance.now() + 100);
  assert.equal(count.textContent, "0");
  assert.equal(asked.length, 1, "it asks for the next frame");
});

test("every command explains itself", () => {
  for (const name of [
    "commands/check",
    "commands/list",
    "commands/record-asset",
    "commands/start-game",
    "commands/values-left",
    "create-game/create-game",
    "generate",
  ]) {
    const command = [join(house, "tools/repository-checks", `${name}.ts`)];
    const { status, output } = run("node", [...command, "--help"], { cwd: house });
    assert.equal(status, 0, name);
    assert.match(output, /npm (?:run|start)/, name);
    assert.equal(run("node", [...command, "--nonsense"], { cwd: house }).status, 2, name);
  }
});

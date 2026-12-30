import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { makeGame } from "../create-game/make-game.ts";
import { Report } from "../report.ts";
import { house, openRepository } from "../repository.ts";
import { askGit } from "../run.ts";
import { merge, put } from "../try-checks.ts";
import { openProjects } from "./open-projects.ts";

mkdirSync(join(house, ".work"), { recursive: true });

interface Change {
  readonly engine?: string;
  readonly spoil: (game: string) => void;
}

function openAfter({ engine = "browser", spoil }: Change): string {
  const root = mkdtempSync(join(house, ".work", "open-test-"));
  try {
    askGit(root, "init", "--quiet");
    makeGame(root, { folder: "games/kites", engine, mayBeSold: false });
    spoil(join(root, "games/kites"));
    const report = new Report();
    openProjects(openRepository(root), report, []);
    return report.problems.map(({ where, what }) => `${where} ${what}`).join("\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const setTest = (game: string, words: string[]): void => merge(game, "game.json", { test: words });

test("a good game opens", () => {
  assert.equal(openAfter({ spoil: () => {} }), "");
});

for (const [name, message, spoil] of [
  [
    "a game that lacks a file it uses",
    /play\.presentation\.ts/,
    (game: string) => rmSync(join(game, "rendering/play.presentation.ts")),
  ],
  [
    "a game that changes itself when it is opened",
    /changes when it is opened: .*index\.html/,
    (game: string) => put(game, ".gitignore", "/node_modules/\n"),
  ],
] as const) {
  test(name, () => assert.match(openAfter({ spoil }), message));
}

test("a failing test counts, even when nothing here can open the engine", () => {
  const spoil = (game: string): void => setTest(game, ["node", "-e", "process.exit(1)"]);
  assert.match(openAfter({ engine: "unity", spoil }), /games\/kites fails:/);
});

test("a page without a build step opens", () => {
  const spoil = (game: string): void => {
    rmSync(join(game, "package.json"));
    setTest(game, ["node", "--test"]);
  };
  assert.equal(openAfter({ spoil }), "");
});

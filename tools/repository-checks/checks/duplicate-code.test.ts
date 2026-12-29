import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { makeGame } from "../create-game/make-game.ts";
import { list } from "../open-projects/known-violations.ts";
import { Report } from "../report.ts";
import { house, openRepository, readText } from "../repository.ts";
import { askGit } from "../run.ts";
import { addTool, put, tryChecks } from "../try-checks.ts";
import { checkCopies } from "./duplicate-code.ts";

const { good, workshop, elsewhere } = tryChecks((root) => {
  makeGame(root, { folder: "games/kites", engine: "browser", mayBeSold: false });
  addTool(root, "counting");
});

function problemsOf(
  spoil: (root: string) => void,
  spoilLater = (_root: string): void => {},
): string {
  const root = mkdtempSync(join(workshop, "one-check-"));
  cpSync(good, root, { recursive: true });
  spoil(root);
  const repository = openRepository(root);
  spoilLater(root);
  const report = new Report();
  checkCopies(repository, report);
  return report.problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
}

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
  const problems = problemsOf((root) => {
    putCopies(root, `libraries/counting/core/add.ts`, "tools/timing/core/add.ts");
    put(root, ".jscpd.json", { ignore: ["**/*"] });
  });
  assert.match(
    problems,
    /^libraries\/counting\/core\/add\.ts:1 holds the same 40 lines as tools\/timing\/core\/add\.ts:1.*Keep them in one place/,
  );
});
test("a game and an experiment cannot hold the same code", () => {
  const problems = problemsOf((root) => {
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
  const problems = problemsOf((root) => {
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
test("code that may be there twice, and data that looks alike", () => {
  const problems = problemsOf((root) => {
    putCopies(
      root,
      `libraries/counting/core/add.ts`,
      `libraries/counting/core/generated/add.ts`,
      `libraries/counting/core/vendor/add.ts`,
      "tools/repository-checks/create-game/templates/browser/add.ts",
      "games/kites/vendor/add.ts",
      "experiments/boats/generated/add.ts",
      "games/kites/add.test.ts",
      "experiments/boats/test/add.ts",
    );
    for (const name of ["add.tool.json", "take.tool.json", "add.example.json", "package.json"]) {
      put(root, `libraries/counting/commands/${name}`, { ...copied });
    }
  });
  assert.equal(problems, "");
});
test("code that one file holds twice", () => {
  const problems = problemsOf((root) =>
    put(root, "games/kites/twice.ts", `${copied.join("\n")}\n`.repeat(2)),
  );
  assert.equal(problems, "");
});
test("a game and an experiment that share no code", () => {
  const problems = problemsOf((root) => rmSync(join(root, "libraries"), { recursive: true }));
  assert.equal(problems, "");
});
test("a search for copies that fails is not one that found nothing", () => {
  const problems = problemsOf(
    () => {},
    (root) => rmSync(join(root, "libraries"), { recursive: true }),
  );
  assert.match(problems, /could not be looked for, because jscpd failed: Error: .* libraries/);
});

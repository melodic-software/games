import { rmSync } from "node:fs";
import { join } from "node:path";

import { list } from "../open-projects/known-violations.ts";
import { askGit } from "../run.ts";
import { addTool, commit, put, tryChecks } from "../try-checks.ts";
import { checkNamedValues } from "./named-values.ts";

const { accepts, refuses, elsewhere } = tryChecks((root) => {
  addTool(root, "folding");
  put(root, "experiments/paper/experiment.json", {
    question: "Will it fly?",
    measure: "Distance",
    stopRule: "One throw",
  });
}, checkNamedValues);
const fold = "libraries/folding/core/fold.ts";
const fly = "experiments/paper/fly.ts";

refuses("an unnamed number in an experiment", /fly\.ts:2 .*37 beside \*/, (root) =>
  put(root, fly, "export function speed(wind) {\n  return wind * 37;\n}"),
);
accepts(
  "a named number and an index in a private repository",
  (root) => put(root, fly, "const gust = 37; export const speed = (wind) => wind[3] * gust;"),
  elsewhere,
);
refuses("a pattern copied into a second file", /fold\.ts:1 .*pattern .*fly\.ts:1/, (root) => {
  put(root, fold, "export const shape = /fold-here/g;");
  put(root, fly, "export const mark = /fold-here/;");
});
accepts("a pattern used twice in its own file", (root) =>
  put(root, fold, "export const shape = /fold-here/g; export const mark = /fold-here/;"),
);
refuses("a port in a script that code already claimed", /port 4730.*package\.json/, (root) => {
  put(root, fold, "export const usualPort = 4730;");
  put(root, "package.json", { scripts: { play: "vite --port=4730" } });
});
accepts("numbers in tests, fixtures and generated code", (root) => {
  for (const path of [
    "throw.test.ts",
    "fixtures/plane.ts",
    "fixture-throw.js",
    "generated/throw.ts",
  ]) {
    put(root, `experiments/paper/${path}`, "launch(37);");
  }
});

const known = { [fly]: { unnamedNumbers: 1 } };
const flight = "export const turn = (wind) => wind * 37;";

accepts(
  "the private repository keeps its own counts",
  (root) => {
    put(root, fly, flight);
    put(root, list, known);
  },
  elsewhere,
);
refuses("a second fault in a listed file", /2 here, 1 known/, (root) => {
  put(root, fly, `${flight}\nlaunch(73);`);
  put(root, list, known);
});
refuses("using one file's allowance in another", /fold\.ts:1 .*37 beside/, (root) => {
  put(root, fold, flight);
  put(root, list, known);
});
refuses("a leftover allowance for a deleted file", /0 of 1 left.*Remove unnamedNumbers/, (root) =>
  put(root, list, known),
);
refuses("a list with a nonnumeric allowance", /bad count/, (root) =>
  put(root, list, { [fly]: { unnamedNumbers: "many" } }),
);

function onMain(root: string): void {
  put(root, fly, flight);
  put(root, list, known);
  commit(root);
  askGit(root, "update-ref", "refs/remotes/origin/main", "HEAD");
}

refuses(
  "raising the count in the same commit as the new fault",
  /raises unnamedNumbers/,
  (root) => {
    onMain(root);
    put(root, fly, `${flight}\nlaunch(73);`);
    put(root, list, { [fly]: { unnamedNumbers: 2 } });
    commit(root);
  },
);
refuses("a clone without the history to compare the list with", /lacks its history/, (root) => {
  onMain(root);
  askGit(root, "update-ref", "-d", "refs/remotes/origin/main");
  askGit(root, "remote", "add", "origin", "https://example.com/games.git");
});
accepts("removing a fault and its allowance together", (root) => {
  onMain(root);
  put(root, fly, "export const gust = 37;");
  put(root, list, {});
});
const land = "experiments/paper/land.ts";
accepts("a file that moved takes its allowance along", (root) => {
  onMain(root);
  rmSync(join(root, fly));
  put(root, land, flight);
  put(root, list, { [land]: { unnamedNumbers: 1 } });
});
refuses(
  "an allowance for a new file beside the old one",
  /raises unnamedNumbers for .*land/,
  (root) => {
    onMain(root);
    put(root, land, flight);
    put(root, list, { ...known, [land]: { unnamedNumbers: 1 } });
  },
);

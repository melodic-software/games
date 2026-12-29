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
const land = "experiments/paper/land.ts";

const claim = "export const usualPort = 4730;";

accepts("unnamed numbers and repeated texts, which a reviewer can list", (root) => {
  put(root, fold, 'export const shape = /fold-here/g; export const door = "/door"; lift(37);');
  put(root, fly, 'export const mark = /fold-here/; open("/door"); lift(37);');
});
refuses("a port that two files claim", /fold\.ts:1 .*port 4730.*fly\.ts:1/, (root) => {
  put(root, fold, claim);
  put(root, fly, claim);
});
refuses("a port in a script that code already claimed", /port 4730.*package\.json/, (root) => {
  put(root, fold, claim);
  put(root, "package.json", { scripts: { play: "vite --port=4730" } });
});
accepts("ports in tests, fixtures and generated code", (root) => {
  put(root, fold, claim);
  for (const path of [
    "throw.test.ts",
    "fixtures/plane.ts",
    "test/plane.ts",
    "test-support/plane.ts",
    "fixture-throw.js",
    "generated/throw.ts",
  ]) {
    put(root, `experiments/paper/${path}`, claim);
  }
});

const known = { [fold]: { copiedFacts: 1 }, [fly]: { copiedFacts: 1 } };
const claimTwice = (root: string): void => {
  put(root, fold, claim);
  put(root, fly, claim);
};

accepts(
  "the private repository keeps its own counts",
  (root) => {
    claimTwice(root);
    put(root, list, known);
  },
  elsewhere,
);
refuses("a second fault in a listed file", /2 here, 1 known/, (root) => {
  put(root, fold, `${claim} export const nextPort = 4731;`);
  put(root, fly, `${claim} export const nextPort = 4731;`);
  put(root, list, known);
});
refuses("using one file's allowance in another", /land\.ts:1 .*port 4730/, (root) => {
  put(root, fold, claim);
  put(root, land, claim);
  put(root, list, known);
});
refuses("a leftover allowance for a deleted file", /0 of 1 left.*Remove copiedFacts/, (root) =>
  put(root, list, known),
);
refuses("a list with a nonnumeric allowance", /bad count/, (root) =>
  put(root, list, { [fly]: { copiedFacts: "many" } }),
);

function onMain(root: string): void {
  claimTwice(root);
  put(root, list, known);
  commit(root);
  askGit(root, "update-ref", "refs/remotes/origin/main", "HEAD");
}

refuses("raising the count in the same commit as the new fault", /raises copiedFacts/, (root) => {
  onMain(root);
  put(root, fly, `${claim} export const nextPort = 4731;`);
  put(root, fold, `${claim} export const nextPort = 4731;`);
  put(root, list, { [fold]: { copiedFacts: 2 }, [fly]: { copiedFacts: 2 } });
  commit(root);
});
refuses("a clone without the history to compare the list with", /lacks its history/, (root) => {
  onMain(root);
  askGit(root, "update-ref", "-d", "refs/remotes/origin/main");
  askGit(root, "remote", "add", "origin", "https://example.com/games.git");
});
accepts("removing a fault and its allowance together", (root) => {
  onMain(root);
  put(root, fly, "export {};");
  put(root, list, {});
});
accepts("a file that moved takes its allowance along", (root) => {
  onMain(root);
  rmSync(join(root, fly));
  put(root, land, claim);
  put(root, list, { [fold]: { copiedFacts: 1 }, [land]: { copiedFacts: 1 } });
});
refuses(
  "an allowance for a new file beside the old one",
  /raises copiedFacts for .*land/,
  (root) => {
    onMain(root);
    put(root, land, claim);
    put(root, list, { ...known, [land]: { copiedFacts: 1 } });
  },
);

import { rmSync } from "node:fs";
import { join } from "node:path";

import type { Report } from "../report.ts";
import { type CodeFiles, readText } from "../repository.ts";
import { askGit } from "../run.ts";
import { addTool, commit, put, tryChecks } from "../try-checks.ts";
import { list, refuseNew } from "./known-violations.ts";

const fold = "libraries/folding/core/fold.ts";
const fly = "experiments/paper/fly.ts";
const land = "experiments/paper/land.ts";

function refuseFaults(repository: CodeFiles, report: Report): void {
  const { root, files } = repository;
  const found = files
    .filter((path) => [fold, fly, land].includes(path))
    .flatMap((path) =>
      readText(root, path)
        .split("\n")
        .flatMap((text, at) =>
          text.includes("fault") ? [{ path, line: at + 1, what: "holds a fault" }] : [],
        ),
    );
  refuseNew(repository, report, { check: "copiedLines", found, fix: "Correct it" });
}

const { accepts, refuses, elsewhere } = tryChecks((root) => {
  addTool(root, "folding");
  put(root, "experiments/paper/experiment.json", {
    question: "Will it fly?",
    measure: "Distance",
    stopRule: "One throw",
  });
}, refuseFaults);

const known = { [fly]: { copiedLines: 1 } };
const fault = "// fault\n";

refuses("a fault that no list names", /fly\.ts:1 holds a fault\. Correct it/, (root) =>
  put(root, fly, fault),
);
accepts(
  "the private repository keeps its own counts",
  (root) => {
    put(root, fly, fault);
    put(root, list, known);
  },
  elsewhere,
);
refuses("a second fault in a listed file", /2 here, 1 known/, (root) => {
  put(root, fly, fault.repeat(2));
  put(root, list, known);
});
refuses("using one file's allowance in another", /fold\.ts:1 holds a fault/, (root) => {
  put(root, fold, fault);
  put(root, list, known);
});
refuses("a leftover allowance for a deleted file", /0 of 1 left.*Remove copiedLines/, (root) =>
  put(root, list, known),
);
refuses("a list with a nonnumeric allowance", /bad count/, (root) =>
  put(root, list, { [fly]: { copiedLines: "many" } }),
);
refuses("an allowance for a check that does not exist", /bad count/, (root) =>
  put(root, list, { [fly]: { copiedFacts: 1 } }),
);

function onMain(root: string): void {
  put(root, fly, fault);
  put(root, list, known);
  commit(root);
  askGit(root, "update-ref", "refs/remotes/origin/main", "HEAD");
}

refuses("raising the count in the same commit as the new fault", /raises copiedLines/, (root) => {
  onMain(root);
  put(root, fly, fault.repeat(2));
  put(root, list, { [fly]: { copiedLines: 2 } });
  commit(root);
});
refuses("a clone without the history to compare the list with", /lacks its history/, (root) => {
  onMain(root);
  askGit(root, "update-ref", "-d", "refs/remotes/origin/main");
  askGit(root, "remote", "add", "origin", "https://example.com/games.git");
});
accepts("removing a fault and its allowance together", (root) => {
  onMain(root);
  put(root, fly, "export {};\n");
  put(root, list, {});
});
accepts("a file that moved takes its allowance along", (root) => {
  onMain(root);
  rmSync(join(root, fly));
  put(root, land, fault);
  put(root, list, { [land]: { copiedLines: 1 } });
});
refuses(
  "an allowance for a new file beside the old one",
  /raises copiedLines for .*land/,
  (root) => {
    onMain(root);
    put(root, land, fault);
    put(root, list, { ...known, [land]: { copiedLines: 1 } });
  },
);

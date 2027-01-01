import assert from "node:assert/strict";
import test from "node:test";

import { Report } from "../report.ts";
import { house } from "../repository.ts";
import { Selection } from "../selection.ts";
import { readSettings } from "../settings.ts";
import { checkCircles } from "./circular-dependencies.ts";

const circle = "needs itself: libraries/counting -> libraries/timing -> libraries/counting";

function problemsOfCycle(first: string, second: string): string[] {
  const packages = [
    { name: "counting", folder: "libraries/counting", manifest: { [first]: { timing: "*" } } },
    { name: "timing", folder: "libraries/timing", manifest: { [second]: { counting: "*" } } },
  ];
  const modules = packages.map(({ folder }) => folder);
  const repository = {
    root: "",
    files: [],
    modules,
    packages,
    selection: Selection.everything,
    settings: readSettings(house),
  };
  const report = new Report();
  checkCircles(repository, report);
  return report.problems.map(({ what }) => what);
}

for (const [first, second] of [
  ["dependencies", "dependencies"],
  ["dependencies", "devDependencies"],
  ["devDependencies", "devDependencies"],
] as const) {
  test(`a cycle through ${first} and ${second} is refused`, () => {
    assert.deepEqual(problemsOfCycle(first, second), [circle]);
  });
}

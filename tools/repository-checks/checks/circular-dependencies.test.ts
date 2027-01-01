import assert from "node:assert/strict";
import test from "node:test";

import { Report } from "../report.ts";
import { house } from "../repository.ts";
import { readSettings } from "../settings.ts";
import { checkCircles } from "./circular-dependencies.ts";

const circle = "needs itself: libraries/counting -> libraries/timing -> libraries/counting";

function cycleThrough(first: string, second: string) {
  const packages = [
    { name: "counting", folder: "libraries/counting", manifest: { [first]: { timing: "*" } } },
    { name: "timing", folder: "libraries/timing", manifest: { [second]: { counting: "*" } } },
  ];
  const capabilities = packages.map(({ folder }) => folder);
  return (circlesIncludeDevDependencies: boolean) => {
    const settings = { ...readSettings(house), circlesIncludeDevDependencies };
    const repository = { root: "", files: [], capabilities, packages, settings };
    const report = new Report();
    checkCircles(repository, report);
    return report.problems.map(({ what }) => what);
  };
}

test("runtime dependencies always count", () => {
  const problems = cycleThrough("dependencies", "dependencies");
  assert.deepEqual(problems(false), [circle]);
  assert.deepEqual(problems(true), [circle]);
});

for (const kind of ["dependencies", "devDependencies"]) {
  test(`a cycle through ${kind} and devDependencies counts only where the settings say so`, () => {
    const problems = cycleThrough(kind, "devDependencies");
    assert.deepEqual(problems(false), []);
    assert.deepEqual(problems(true), [circle]);
  });
}

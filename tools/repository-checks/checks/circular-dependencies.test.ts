import assert from "node:assert/strict";
import test from "node:test";

import { Report } from "../report.ts";
import { checkCircles } from "./circular-dependencies.ts";

const circle = "needs itself: libraries/counting -> libraries/timing -> libraries/counting";

function cycleThrough(first: string, second: string) {
  const packages = [
    { name: "counting", folder: "libraries/counting", manifest: { [first]: { timing: "*" } } },
    { name: "timing", folder: "libraries/timing", manifest: { [second]: { counting: "*" } } },
  ];
  const capabilities = packages.map(({ folder }) => folder);
  const repository = { root: "", files: [], everyoneCanRead: true, capabilities, packages };
  return (options?: Parameters<typeof checkCircles>[2]) => {
    const report = new Report();
    checkCircles(repository, report, options);
    return report.problems.map(({ what }) => what);
  };
}

test("runtime dependencies always count", () => {
  const problems = cycleThrough("dependencies", "dependencies");
  assert.deepEqual(problems(), [circle]);
  assert.deepEqual(problems({ includeDevDependencies: true }), [circle]);
});

for (const kind of ["dependencies", "devDependencies"]) {
  test(`a cycle through ${kind} and devDependencies requires opt-in`, () => {
    const problems = cycleThrough(kind, "devDependencies");
    assert.deepEqual(problems(), []);
    assert.deepEqual(problems({ includeDevDependencies: false }), []);
    assert.deepEqual(problems({ includeDevDependencies: true }), [circle]);
  });
}

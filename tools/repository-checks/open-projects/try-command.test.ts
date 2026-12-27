import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { Report } from "../report.ts";
import { tryCommand } from "./try-command.ts";

const passingTitle = "an error is told once";
const failingTitle = "the light stays on";

test("The report quoted a passing test with error in its title, and not the one that failed.", () => {
  const folder = mkdtempSync(join(tmpdir(), "try-command-"));
  try {
    writeFileSync(
      join(folder, "light.test.mjs"),
      `import test from "node:test";
      for (let i = 0; i < 20; i += 1) test("${passingTitle}", () => {});
      test("${failingTitle}", () => { throw new Error("It went out"); });`,
    );
    const report = new Report();
    const place = { owner: "light", cwd: folder, program: "" };
    const words = ["node", "--test", "--test-reporter=spec"];
    assert.equal(tryCommand({ words, isTest: true }, place, report), false);
    const [problem] = report.problems;
    assert.match(problem?.what ?? "", /the light stays on[\s\S]*It went out/);
    assert.doesNotMatch(problem?.what ?? "", /an error is told once/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

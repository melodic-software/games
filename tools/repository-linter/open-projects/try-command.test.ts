import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { Report } from "../report.ts";
import { tryCommand } from "./try-command.ts";

const place = { owner: "light", cwd: import.meta.dirname };
const saying = (words: string) => ["node", "--eval", `console.log(${JSON.stringify(words)})`];

for (const [name, command, isGood, told] of [
  ["a command that is no test", { words: saying("done") }, true, undefined],
  ["a test that says how many passed", { words: saying("tests 3"), isTest: true }, true, undefined],
  [
    "a test that says nothing about its number",
    { words: saying("done"), isTest: true },
    true,
    /^gap: Whether .* tests anything/,
  ],
  [
    "a test that left some out",
    { words: saying("tests 3\nskipped 2"), isTest: true },
    true,
    /^gap: What some tests .* would show.*skipped 2/,
  ],
  [
    "a test that ran nothing",
    { words: saying("tests 0"), isTest: true },
    false,
    /^problem: fails: [\s\S]* and said:\s+tests 0$/,
  ],
  ["a command that fails", { words: ["node", "--eval", "process.exit(4)"] }, false, /ended with 4/],
  [
    "a program that is not here",
    { words: ["no-such-program-here", "--version"] },
    false,
    /^gap: .*no-such-program-here is not on this computer/,
  ],
] as const) {
  test(`what is told about ${name}`, async () => {
    const report = new Report();
    const words = [...command.words];
    assert.equal(await tryCommand({ ...command, words }, place, report), isGood);
    const all = [
      ...report.problems.map(({ what }) => `problem: ${what}`),
      ...[...report.gaps.keys()].map((why) => `gap: ${why}`),
    ];
    assert.equal(all.length, told ? 1 : 0, all.join("\n"));
    assert.match(all.join("\n"), told ?? /^$/);
  });
}

for (const [reason, isNamed] of [
  ["Run: npx playwright-core install chromium", true],
  ["Run: npx playwright-core install webkit", true],
  ["There is no browser here", true],
  ["ImageMagick is not on this computer", false],
] as const) {
  test(`the summary of a check that left out a test: ${reason}`, async () => {
    const report = new Report();
    const others = Array.from(
      { length: 9 },
      (_, place) => `﹣ wind ${place} (0.1ms) # Gust ${place}`,
    );
    const words = saying(
      ["tests 11", "skipped 10", ...others, `﹣ sun (0.1ms) # ${reason}`].join("\n"),
    );
    assert.equal(await tryCommand({ words, isTest: true }, place, report), true);
    const named = isNamed ? ", among them browser tests of light" : "";
    assert.equal(report.summarize(), `GOOD, apart from 1 things that were not checked${named}.`);
  });
}

const passingTitle = "an error is told once";
const failingTitle = "the light stays on";

test("The report quoted a passing test with error in its title, and not the one that failed.", async () => {
  const folder = mkdtempSync(join(tmpdir(), "try-command-"));
  try {
    writeFileSync(
      join(folder, "light.test.mjs"),
      `import test from "node:test";
      for (let i = 0; i < 20; i += 1) test("${passingTitle}", () => {});
      test("${failingTitle}", () => { throw new Error("It went out"); });`,
    );
    const report = new Report();
    const place = { owner: "light", cwd: folder };
    const words = ["node", "--test", "--test-reporter=spec"];
    assert.equal(await tryCommand({ words, isTest: true }, place, report), false);
    const [problem] = report.problems;
    assert.match(problem?.what ?? "", /the light stays on[\s\S]*It went out/);
    assert.doesNotMatch(problem?.what ?? "", /an error is told once/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

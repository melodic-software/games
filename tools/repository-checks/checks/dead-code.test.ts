import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

import { Report } from "../report.ts";
import type { Outcome, run } from "../run.ts";
import { checkDeadCode } from "./dead-code.ts";

const clean: Outcome = { status: 0, output: "", errors: "", isMissing: false, isTooSlow: false };

function reportOf(
  outcome: Partial<Outcome>,
  { enabled, hasBinary = true }: { readonly enabled?: boolean; readonly hasBinary?: boolean } = {},
) {
  const calls: [string, readonly string[]][] = [];
  const runProgram: typeof run = (program, words) => {
    calls.push([program, words]);
    return { ...clean, ...outcome };
  };
  const report = new Report();
  checkDeadCode({ root: "." }, report, {
    runProgram,
    hasBinary: () => hasBinary,
    ...(enabled !== undefined && { enabled }),
  });
  return { calls, problems: report.problems, gaps: [...report.gaps.keys()] };
}

test("knip does not run unless it is asked for", () => {
  assert.deepEqual(reportOf({ status: 1 }), { calls: [], problems: [], gaps: [] });
});

test("nothing unused is accepted", () => {
  assert.deepEqual(reportOf({}, { enabled: true }), {
    calls: [[process.execPath, [join("node_modules", "knip", "bin", "knip.js"), "--no-progress"]]],
    problems: [],
    gaps: [],
  });
});

test("what knip finds is refused", () => {
  const { problems } = reportOf(
    { status: 1, output: "Unused exports (1)\nlamp\n" },
    { enabled: true },
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0]?.what ?? "", /Unused exports \(1\)\nlamp/);
  assert.match(problems[0]?.fix ?? "", /knip\.json/);
});

test("a knip that fails is not taken for a clean answer", () => {
  const { problems } = reportOf({ status: 2, errors: "Bad settings\n" }, { enabled: true });
  assert.match(problems[0]?.what ?? "", /knip failed: Bad settings/);
});

test("a missing knip binary or package is named as a gap", () => {
  const absent = reportOf({}, { enabled: true, hasBinary: false });
  assert.deepEqual(absent.calls, []);
  assert.deepEqual(absent.problems, []);
  assert.match(absent.gaps.join(), /Run: npm install/);

  const missing = reportOf({ status: null, isMissing: true }, { enabled: true });
  assert.deepEqual(missing.problems, []);
  assert.match(missing.gaps.join(), /Run: npm install/);
});

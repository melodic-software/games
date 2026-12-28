import assert from "node:assert/strict";
import test from "node:test";

import { Report } from "../report.ts";
import type { Outcome, run } from "../run.ts";
import { checkDeadCode } from "./dead-code.ts";

const clean: Outcome = { status: 0, output: "", errors: "", isMissing: false, isTooSlow: false };

function reportOf(outcome: Partial<Outcome>, enabled?: boolean) {
  const calls: string[] = [];
  const runProgram: typeof run = (program) => {
    calls.push(program);
    return { ...clean, ...outcome };
  };
  const report = new Report();
  checkDeadCode({ root: "." }, report, { runProgram, ...(enabled !== undefined && { enabled }) });
  return { calls, problems: report.problems, gaps: [...report.gaps.keys()] };
}

test("knip does not run unless it is asked for", () => {
  assert.deepEqual(reportOf({ status: 1 }), { calls: [], problems: [], gaps: [] });
});

test("nothing unused is accepted", () => {
  assert.deepEqual(reportOf({}, true), { calls: ["knip"], problems: [], gaps: [] });
});

test("what knip finds is refused", () => {
  const { problems } = reportOf({ status: 1, output: "Unused exports (1)\nlamp\n" }, true);
  assert.equal(problems.length, 1);
  assert.match(problems[0]?.what ?? "", /Unused exports \(1\)\nlamp/);
  assert.match(problems[0]?.fix ?? "", /knip\.json/);
});

test("a knip that fails is not taken for a clean answer", () => {
  const { problems } = reportOf({ status: 2, errors: "Bad settings\n" }, true);
  assert.match(problems[0]?.what ?? "", /knip failed: Bad settings/);
});

test("a missing knip is named as a gap", () => {
  const { problems, gaps } = reportOf({ status: null, isMissing: true }, true);
  assert.deepEqual(problems, []);
  assert.match(gaps.join(), /knip is not on this computer/);
});

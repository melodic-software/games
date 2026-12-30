import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

import { Report } from "../report.ts";
import type { Outcome, runAsync } from "../run.ts";
import { checkDeadCode } from "./dead-code.ts";

const clean: Outcome = { status: 0, output: "", errors: "", isMissing: false, isTooSlow: false };

async function reportOf(
  outcome: Partial<Outcome>,
  { enabled, hasBinary = true }: { readonly enabled?: boolean; readonly hasBinary?: boolean } = {},
) {
  const calls: [string, readonly string[]][] = [];
  const runProgram: typeof runAsync = (program, words) => {
    calls.push([program, words]);
    return Promise.resolve({ ...clean, ...outcome });
  };
  const report = new Report();
  await checkDeadCode({ root: "." }, report, {
    runProgram,
    hasBinary: () => hasBinary,
    ...(enabled !== undefined && { enabled }),
  });
  return { calls, problems: report.problems, gaps: [...report.gaps.keys()] };
}

test("knip does not run unless it is asked for", async () => {
  assert.deepEqual(await reportOf({ status: 1 }), { calls: [], problems: [], gaps: [] });
});

test("nothing unused is accepted", async () => {
  assert.deepEqual(await reportOf({}, { enabled: true }), {
    calls: [
      [
        process.execPath,
        [join("node_modules", "knip", "bin", "knip.js"), "--no-progress", "--cache"],
      ],
    ],
    problems: [],
    gaps: [],
  });
});

test("what knip finds is refused", async () => {
  const { problems } = await reportOf(
    { status: 1, output: "Unused exports (1)\nlamp\n" },
    { enabled: true },
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0]?.what ?? "", /Unused exports \(1\)\nlamp/);
  assert.match(problems[0]?.fix ?? "", /knip\.json/);
});

test("a knip that fails is not taken for a clean answer", async () => {
  const { problems } = await reportOf({ status: 2, errors: "Bad settings\n" }, { enabled: true });
  assert.match(problems[0]?.what ?? "", /knip failed: Bad settings/);
});

test("a missing knip binary or package is named as a gap", async () => {
  const absent = await reportOf({}, { enabled: true, hasBinary: false });
  assert.deepEqual(absent.calls, []);
  assert.deepEqual(absent.problems, []);
  assert.match(absent.gaps.join(), /Run: npm install/);

  const missing = await reportOf({ status: null, isMissing: true }, { enabled: true });
  assert.deepEqual(missing.problems, []);
  assert.match(missing.gaps.join(), /Run: npm install/);
});

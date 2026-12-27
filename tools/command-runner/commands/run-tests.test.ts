import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import { nodeTestFlags, testConcurrency } from "./run-tests.ts";

test("defaults to at most four concurrent test workers", () => {
  assert.equal(testConcurrency(undefined, 24), 4);
  assert.equal(testConcurrency("", 8), 4);
  assert.equal(testConcurrency("  ", 2), 2);
  assert.equal(testConcurrency(undefined, 0), 1);
});

test("accepts positive integer NODE_TEST_CONCURRENCY overrides", () => {
  assert.equal(testConcurrency("1", 24), 1);
  assert.equal(testConcurrency("6", 24), 6);
  for (const bad of ["0", "-1", "two", "3.5"]) {
    assert.throws(() => testConcurrency(bad, 24), RangeError);
  }
});

test("adds --test-concurrency unless already passed on the command line", () => {
  assert.deepEqual(
    nodeTestFlags(["--test-reporter=dot", "tools/repository-checks/**/*.test.ts"], 4),
    [
      "--test",
      "--test-concurrency=4",
      "--test-reporter=dot",
      "tools/repository-checks/**/*.test.ts",
    ],
  );
  assert.deepEqual(nodeTestFlags(["--test", "--test-reporter=dot", "a.test.ts"], 4), [
    "--test",
    "--test-concurrency=4",
    "--test-reporter=dot",
    "a.test.ts",
  ]);
  assert.deepEqual(nodeTestFlags(["--test-concurrency=2", "a.test.ts"], 4), [
    "--test",
    "--test-concurrency=2",
    "a.test.ts",
  ]);
  assert.deepEqual(nodeTestFlags(["--test-concurrency", "2", "a.test.ts"], 4), [
    "--test",
    "--test-concurrency",
    "2",
    "a.test.ts",
  ]);
});

test("exits with code 2 when NODE_TEST_CONCURRENCY is not a positive integer", () => {
  const script = import.meta.filename.replace(/\.test\.ts$/, ".ts");
  const { status, stderr } = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, NODE_TEST_CONCURRENCY: "bad" },
  });
  assert.equal(status, 2);
  assert.match(stderr, /NODE_TEST_CONCURRENCY must be a positive integer/);
});

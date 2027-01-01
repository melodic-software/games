import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { isHookInstalled, run, runBeside } from "./run.ts";

function isRunning(id: number): boolean {
  try {
    process.kill(id, 0);
    return true;
  } catch {
    return false;
  }
}

test("a test that never ends is stopped together with everything it started", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "never-ends-"));
  try {
    const endless =
      'import { writeFileSync } from "node:fs";\nwriteFileSync("id", String(process.pid));\nfor (;;) {}\n';
    writeFileSync(join(cwd, "endless.test.mjs"), endless);
    writeFileSync(join(cwd, "package.json"), '{ "scripts": { "test": "node --test" } }');
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const { isTooSlow } = run("npm", ["test"], { cwd, seconds: 3, env });
    const id = Number(readFileSync(join(cwd, "id"), "utf8"));
    await wait(200);
    assert.equal(isTooSlow, true);
    assert.equal(isRunning(id), false, `Program ${id} still runs.`);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a time limit changes nothing for a program that ends", () => {
  const cwd = tmpdir();
  const good = run("node", ["-e", "console.log('yes')"], { cwd, seconds: 20 });
  assert.deepEqual([good.status, good.output, good.isTooSlow], [0, "yes\n", false]);
  const bad = run("node", ["-e", "process.exit(7)"], { cwd, seconds: 20 });
  assert.equal(bad.status, 7);
  const absent = run("no-such-program", [], { cwd, seconds: 20 });
  assert.equal(absent.isMissing, true);
});

test("a program that cannot start beside the others is told with its reason", async () => {
  const { status, output } = await runBeside("no-such-program", [], tmpdir());
  assert.notEqual(status, 0);
  assert.match(output, /no-such-program ENOENT/);
});

test("a folder without Git has no hook", () => {
  const cwd = mkdtempSync(join(tmpdir(), "no-git-"));
  try {
    assert.equal(isHookInstalled(cwd), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

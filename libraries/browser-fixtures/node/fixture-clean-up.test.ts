import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const PATIENCE_MS = 60_000;

for (const [ending, body, expected] of [
  ["pass", "", 0],
  ["fail", 'throw new Error("The test failed");', 1],
] as const) {
  test(`the fixture leaves no cache behind after tests that ${ending}`, (t) => {
    const scratch = mkdtempSync(join(tmpdir(), "fixture-clean-up-"));
    t.after(() => rmSync(scratch, { recursive: true, force: true }));
    const fixture = JSON.stringify(import.meta.resolve("./fixture-browser.ts"));
    const folder = JSON.stringify(join(import.meta.dirname, "fixtures/lamp"));
    const script = `import assert from "node:assert/strict";
import test from "node:test";
import { onScreen } from ${fixture};
const screen = await onScreen(${folder});
test("inner", () => { assert.equal(typeof screen.openPage, "function"); ${body} });`;
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: scratch, TMP: scratch, TEMP: scratch };
    delete env["NODE_TEST_CONTEXT"];
    const { status, signal } = spawnSync(
      process.execPath,
      ["--input-type=module", "--eval", script],
      { env, timeout: PATIENCE_MS, stdio: "ignore" },
    );
    assert.deepEqual([status, signal], [expected, null]);
    assert.deepEqual(
      readdirSync(scratch).filter((name) => name.startsWith("on-screen-")),
      [],
    );
  });
}

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

const PATIENCE_MS = 60_000;
const fixture = JSON.stringify(import.meta.resolve("./fixture-browser.ts"));
const folder = JSON.stringify(join(import.meta.dirname, "fixtures/lamp"));
const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
};

function runChildFixture(t: TestContext, innerBody: string, expected: number): void {
  const scratch = mkdtempSync(join(tmpdir(), "fixture-clean-up-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const script = `import assert from "node:assert/strict";
import test from "node:test";
import { onScreen } from ${fixture};
const screen = await onScreen(${folder});
test("inner", async (t) => { assert.equal(typeof screen.openPage, "function"); ${innerBody} });`;
  const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: scratch, TMP: scratch, TEMP: scratch };
  delete env["NODE_TEST_CONTEXT"];
  const { status, signal } = spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", script],
    { env, timeout: PATIENCE_MS, stdio: "ignore" },
  );
  assert.deepEqual([status, signal], [expected, null]);
  assert.deepEqual(
    readdirSync(scratch).filter(
      (name) => name.startsWith("on-screen-") || name.startsWith("playwright_chromiumdev_profile-"),
    ),
    [],
  );
}

for (const [ending, body, expected] of [
  ["pass", "", 0],
  ["fail", 'throw new Error("The test failed");', 1],
] as const) {
  test(`the fixture leaves no cache behind after tests that ${ending}`, (t) => {
    runChildFixture(t, `assert.equal(typeof screen.openPage, "function"); ${body}`, expected);
  });

  test(
    `opening a browser page closes Chromium and leaves no temp folder after tests that ${ending}`,
    inBrowser,
    (t) => {
      runChildFixture(
        t,
        `const page = await screen.openPage(t, { width: 320, height: 240, page: "index.html" });
assert.equal(page.isClosed(), false);
${body}`,
        expected,
      );
    },
  );
}

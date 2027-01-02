import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";

const shell = (revision: number) =>
  `chromium_headless_shell-${revision}/chrome-headless-shell-linux64/chrome-headless-shell`;

function findAmong(context: TestContext, shells: readonly string[], hasFull: boolean) {
  const folder = mkdtempSync(join(tmpdir(), "newest-chromium-"));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const path of shells) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), "");
  }
  const script = `import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { chromium } from "playwright-core";
import { findNewestChromium } from ${JSON.stringify(import.meta.resolve("./newest-chromium.ts"))};
const full = chromium.executablePath();
if (${hasFull}) {
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, "");
}
const nameOf = (path) => path === full ? "full" : path && relative(${JSON.stringify(folder)}, path).replaceAll("\\\\", "/");
console.log(JSON.stringify({ headless: nameOf(findNewestChromium()), headed: nameOf(findNewestChromium({ headed: true })) }));`;
  const { stdout, stderr } = spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", script],
    {
      cwd: import.meta.dirname,
      env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: folder },
      encoding: "utf8",
    },
  );
  assert.ok(stdout, stderr);
  return JSON.parse(stdout);
}

for (const [installed, shells, hasFull, expected] of [
  ["both browsers", [shell(99_999)], true, { headless: "full", headed: "full" }],
  ["only headless shells", [shell(999), shell(1000)], false, { headless: shell(1000) }],
  ["no browser", [], false, {}],
] as const) {
  test(`the browser that is chosen from ${installed}`, (context) => {
    assert.deepEqual(findAmong(context, shells, hasFull), expected);
  });
}

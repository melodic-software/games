import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";

import {
  browserLaunchOptions,
  createIsolatedProfileDir,
  pointerLockGuardScript,
} from "./browser-isolation.ts";
import { checkBrowserAutomation } from "./checks/browser-automation.ts";
import { Report } from "./report.ts";
import { house, type Repository } from "./repository.ts";

test("browserLaunchOptions enforces headless mode, isolated user-data-dir, and pointer-lock guard", () => {
  const profileDir = join(house, ".work", "sample-browser-profile");
  const options = browserLaunchOptions(profileDir, ["--disable-gpu"]);
  assert.equal(options.headless, true);
  assert.ok(options.args.includes("--headless=new"));
  assert.ok(options.args.includes(`--user-data-dir=${profileDir}`));
  assert.ok(options.args.includes("--disable-gpu"));
  assert.match(options.initScript, /requestPointerLock/);
});

test("browserLaunchOptions refuses empty paths and host browser profile paths", () => {
  assert.throws(() => browserLaunchOptions(""), /non-empty path/);
  assert.throws(
    () => browserLaunchOptions("AppData/Local/Google/Chrome/User Data"),
    /host browser profile/,
  );
  assert.throws(() => browserLaunchOptions(".config/google-chrome"), /host browser profile/);
  assert.throws(() => browserLaunchOptions(".config/chromium"), /host browser profile/);
});

test("createIsolatedProfileDir creates unique per-run directories under baseDir and cleans up", () => {
  const baseDir = join(house, ".work", "browser-isolation-test");
  mkdirSync(baseDir, { recursive: true });
  try {
    const first = createIsolatedProfileDir(baseDir);
    const second = createIsolatedProfileDir(baseDir);
    assert.notEqual(first.dir, second.dir);
    assert.ok(first.dir.startsWith(baseDir));
    assert.ok(existsSync(first.dir));
    assert.ok(existsSync(second.dir));
    first.cleanup();
    second.cleanup();
    assert.equal(existsSync(first.dir), false);
    assert.equal(existsSync(second.dir), false);
  } finally {
    rmSync(baseDir, { recursive: true, force: true });
  }
});

test("createIsolatedProfileDir respects TMPDIR when baseDir is omitted", () => {
  const customTmp = join(house, ".work", "browser-isolation-tmpdir");
  mkdirSync(customTmp, { recursive: true });
  const previousTmpDir = process.env["TMPDIR"];
  process.env["TMPDIR"] = customTmp;
  try {
    const profile = createIsolatedProfileDir();
    assert.ok(profile.dir.startsWith(customTmp));
    assert.ok(existsSync(profile.dir));
    profile.cleanup();
    assert.equal(existsSync(profile.dir), false);
  } finally {
    if (previousTmpDir === undefined) {
      delete process.env["TMPDIR"];
    } else {
      process.env["TMPDIR"] = previousTmpDir;
    }
    rmSync(customTmp, { recursive: true, force: true });
  }
});

test("pointerLockGuardScript stubs Element.prototype.requestPointerLock without invoking native lock", async () => {
  let nativeCalls = 0;
  class FakeElement {
    requestPointerLock(): Promise<void> {
      nativeCalls += 1;
      return Promise.resolve();
    }
  }
  class FakeDocument {
    get pointerLockElement(): unknown {
      return "native-element";
    }
    exitPointerLock(): void {
      nativeCalls += 1;
    }
  }
  const sandbox = {
    Element: FakeElement,
    Document: FakeDocument,
  };
  runInNewContext(pointerLockGuardScript, sandbox);
  const element = new FakeElement();
  const doc = new FakeDocument();
  await element.requestPointerLock();
  doc.exitPointerLock();
  assert.equal(nativeCalls, 0);
  assert.equal(doc.pointerLockElement, null);
});

function checkScripts(files: Readonly<Record<string, string>>): string {
  const scratch = join(house, ".work");
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, "browser-check-"));
  try {
    const paths = Object.keys(files);
    for (const [relativePath, content] of Object.entries(files)) {
      const full = join(root, relativePath);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    const report = new Report();
    checkBrowserAutomation({ root, files: paths } as Repository, report);
    return report.problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const checkScript = (relativePath: string, content: string): string =>
  checkScripts({ [relativePath]: content });

test("checkBrowserAutomation refuses headed launches, missing guards, host profiles, and variable fixed profiles", () => {
  assert.match(
    checkScript(
      "games/kites/capture.ts",
      [
        'import { chromium } from "playwright";',
        "const browser = await chromium.launch({ headless: false });",
        "const context = await browser.newContext();",
        "await context.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); });",
      ].join("\n"),
    ),
    /launches a visible browser window by default/,
  );

  assert.match(
    checkScript(
      "games/kites/capture.ts",
      [
        'import { chromium } from "playwright";',
        "const browser = await chromium.launch({ headless: true });",
        "await browser.close();",
      ].join("\n"),
    ),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript(
      "games/kites/capture.ts",
      [
        'import { chromium } from "playwright";',
        "const browser = await chromium.launch({ headless: true });",
        "const page = await browser.newPage();",
        "await page.evaluate(() => document.body.requestPointerLock());",
        "await browser.close();",
      ].join("\n"),
    ),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript(
      "games/kites/capture.sh",
      [
        "#!/usr/bin/env bash",
        'profile=$(mktemp -d "$TMPDIR/shot-XXXXXX")',
        `trap 'rm -rf "$profile"' EXIT`,
        "# Page init stubs requestPointerLock before capture.",
        'chromium --headless=new --user-data-dir="$profile" http://127.0.0.1:4173',
      ].join("\n"),
    ),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript(
      "games/kites/capture.ts",
      [
        'import { chromium } from "playwright";',
        'const profile = ".config/google-chrome";',
        "const context = await chromium.launchPersistentContext(profile, { headless: true });",
        "await context.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); });",
      ].join("\n"),
    ),
    /points browser automation at a host browser profile/,
  );

  assert.match(
    checkScript(
      "games/kites/capture.ts",
      [
        'import { chromium } from "playwright";',
        'const profile = ".work/shared-profile";',
        "const context = await chromium.launchPersistentContext(profile, { headless: true });",
        "await context.addInitScript(() => {",
        "  Element.prototype.requestPointerLock = () => Promise.resolve();",
        "});",
        "await context.close();",
      ].join("\n"),
    ),
    /passes a persistent profile path to launchPersistentContext without a recognized per-run temporary directory/,
  );

  assert.match(
    checkScript("games/kites/capture.sh", "#!/usr/bin/env bash\nchromium http://127.0.0.1:4173\n"),
    /launches a browser binary without --headless/,
  );

  assert.match(
    checkScript(
      "games/kites/capture.ts",
      'import { spawn } from "node:child_process";\nspawn("chromium", ["http://127.0.0.1:4173"]);\n',
    ),
    /launches a browser binary without --headless/,
  );
});

test("checkBrowserAutomation accepts isolated headless Playwright and CDP-guarded shell scripts", () => {
  assert.equal(
    checkScript(
      "games/kites/capture.ts",
      [
        'import { mkdtempSync } from "node:fs";',
        'import { tmpdir } from "node:os";',
        'import { join } from "node:path";',
        'import { chromium } from "playwright";',
        'const profileDir = mkdtempSync(join(tmpdir(), "shot-"));',
        "const context = await chromium.launchPersistentContext(profileDir, { headless: true });",
        "await context.addInitScript(() => {",
        "  Element.prototype.requestPointerLock = () => Promise.resolve();",
        "});",
        "await context.close();",
      ].join("\n"),
    ),
    "",
  );

  assert.equal(
    checkScript(
      "games/kites/capture.sh",
      [
        "#!/usr/bin/env bash",
        'profile=$(mktemp -d "$TMPDIR/shot-XXXXXX")',
        `trap 'rm -rf "$profile"' EXIT`,
        'chromium --headless=new --user-data-dir="$profile" --remote-debugging-port=9222 http://127.0.0.1:4173 &',
        `cdp_send '{"method":"Page.addScriptToEvaluateOnNewDocument","params":{"source":"Element.prototype.requestPointerLock = () => Promise.resolve();"}}'`,
      ].join("\n"),
    ),
    "",
  );
});

test("checkBrowserAutomation understands split capture packages while still refusing unguarded page owners", () => {
  const guardModule =
    "export function pretendPointerLock() { Element.prototype.requestPointerLock = () => Promise.resolve(); }\n";
  const guardedCapture =
    'import { pretendPointerLock } from "./pretend-pointer-lock.ts";\nexport async function run(browser) { const ctx = await browser.newContext(); await ctx.addInitScript(pretendPointerLock); }\n';
  const adapter =
    'import { chromium } from "playwright-core";\nexport const open = () => chromium.launch({ channel: "chromium" });\n';

  assert.equal(
    checkScripts({
      "capabilities/capture/command/package.json": '{"name":"@melodic-software/capture"}',
      "capabilities/capture/command/browsers/local-chromium.ts": adapter,
      "capabilities/capture/command/page-capture.ts": guardedCapture,
      "capabilities/capture/command/pretend-pointer-lock.ts": guardModule,
    }),
    "",
  );

  assert.match(
    checkScripts({
      "capabilities/capture/command/package.json": '{"name":"@melodic-software/capture"}',
      "capabilities/capture/command/browsers/local-chromium.ts": adapter,
      "capabilities/capture/command/page-capture.ts":
        "export async function run(browser) { const ctx = await browser.newContext(); await ctx.addInitScript(() => {}); }\n",
    }),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScripts({
      "capabilities/capture/command/package.json": '{"name":"@melodic-software/capture"}',
      "capabilities/capture/command/page-capture.ts": guardedCapture,
      "capabilities/capture/command/pretend-pointer-lock.ts": guardModule,
      "capabilities/capture/command/unguarded.ts":
        'import { chromium } from "playwright-core";\nconst b = await chromium.launch({ headless: true });\nawait b.newPage();\n',
    }),
    /unguarded\.ts automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );
});

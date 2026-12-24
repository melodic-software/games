import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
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
import { put } from "./try-checks.ts";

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

const windowsProfileFolders = [
  { folder: "AppData/Local/Google/Chrome/User Data", refused: true },
  { folder: "AppData/Local/Google/Chrome Beta/User Data", refused: true },
  { folder: "AppData/Local/Google/Chrome Dev/User Data", refused: true },
  { folder: "AppData/Local/Google/Chrome SxS/User Data", refused: true },
  { folder: "AppData/Local/Google/Chrome for Testing/User Data", refused: false },
  { folder: "AppData/Local/Microsoft/Edge/User Data", refused: true },
  { folder: "AppData/Local/Microsoft/Edge Beta/User Data", refused: true },
  { folder: "AppData/Local/Microsoft/Edge Dev/User Data", refused: true },
  { folder: "AppData/Local/Microsoft/Edge SxS/User Data", refused: true },
  { folder: "AppData/Local/Chromium/User Data", refused: true },
];

for (const { folder, refused } of windowsProfileFolders) {
  test(`browserLaunchOptions ${refused ? "refuses" : "accepts"} ${folder}`, () => {
    const withSlashes = [folder, `${folder}/Default`].flatMap((path) => [
      path,
      path.toLowerCase(),
      path.toUpperCase(),
    ]);
    const spellings = withSlashes.flatMap((path) => [path, path.replaceAll("/", "\\")]);
    for (const profileDir of spellings) {
      if (refused) {
        assert.throws(() => browserLaunchOptions(profileDir), {
          message: `Refusing to use a host browser profile directory for automation: ${profileDir}`,
        });
      } else {
        const { args } = browserLaunchOptions(profileDir);
        assert.ok(args.includes(`--user-data-dir=${profileDir}`));
      }
    }
  });
}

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
    for (const [relativePath, content] of Object.entries(files)) {
      put(root, relativePath, content);
    }
    const report = new Report();
    checkBrowserAutomation({ root, files: Object.keys(files) } as Repository, report);
    return report.problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const checkScript = (relativePath: string, lines: readonly string[]): string =>
  checkScripts({ [relativePath]: lines.join("\n") });

const importsPlaywright = 'import { chromium } from "playwright";';
const guardInOneLine =
  "await context.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); });";
const guardInThreeLines = [
  "await context.addInitScript(() => {",
  "  Element.prototype.requestPointerLock = () => Promise.resolve();",
  "});",
];

test("checkBrowserAutomation refuses headed launches, missing guards, host profiles, and variable fixed profiles", () => {
  assert.match(
    checkScript("games/kites/capture.ts", [
      importsPlaywright,
      "const browser = await chromium.launch({ headless: false });",
      "const context = await browser.newContext();",
      guardInOneLine,
    ]),
    /launches a visible browser window by default/,
  );

  assert.match(
    checkScript("games/kites/capture.ts", [
      importsPlaywright,
      "const browser = await chromium.launch({ headless: true });",
      "await browser.close();",
    ]),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript("games/kites/capture.ts", [
      importsPlaywright,
      "const browser = await chromium.launch({ headless: true });",
      "const page = await browser.newPage();",
      "await page.evaluate(() => document.body.requestPointerLock());",
      "await browser.close();",
    ]),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript("games/kites/capture.sh", [
      "#!/usr/bin/env bash",
      'profile=$(mktemp -d "$TMPDIR/shot-XXXXXX")',
      `trap 'rm -rf "$profile"' EXIT`,
      "# Page init stubs requestPointerLock before capture.",
      'chromium --headless=new --user-data-dir="$profile" http://127.0.0.1:4173',
    ]),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript("games/kites/capture.ts", [
      importsPlaywright,
      'const profile = ".config/google-chrome";',
      "const context = await chromium.launchPersistentContext(profile, { headless: true });",
      guardInOneLine,
    ]),
    /points browser automation at a host browser profile/,
  );

  assert.match(
    checkScript("games/kites/capture.ts", [
      importsPlaywright,
      'const profile = ".work/shared-profile";',
      "const context = await chromium.launchPersistentContext(profile, { headless: true });",
      ...guardInThreeLines,
      "await context.close();",
    ]),
    /passes a persistent profile path to launchPersistentContext without a recognized per-run temporary directory/,
  );

  assert.match(
    checkScript("games/kites/capture.sh", [
      "#!/usr/bin/env bash",
      "chromium http://127.0.0.1:4173",
      "",
    ]),
    /launches a browser binary without --headless/,
  );

  assert.match(
    checkScript("games/kites/capture.ts", [
      'import { spawn } from "node:child_process";',
      'spawn("chromium", ["http://127.0.0.1:4173"]);',
      "",
    ]),
    /launches a browser binary without --headless/,
  );
});

test("checkBrowserAutomation accepts isolated headless Playwright and CDP-guarded shell scripts", () => {
  assert.equal(
    checkScript("games/kites/capture.ts", [
      'import { mkdtempSync } from "node:fs";',
      'import { tmpdir } from "node:os";',
      'import { join } from "node:path";',
      importsPlaywright,
      'const profileDir = mkdtempSync(join(tmpdir(), "shot-"));',
      "const context = await chromium.launchPersistentContext(profileDir, { headless: true });",
      ...guardInThreeLines,
      "await context.close();",
    ]),
    "",
  );

  assert.equal(
    checkScript("games/kites/capture.sh", [
      "#!/usr/bin/env bash",
      'profile=$(mktemp -d "$TMPDIR/shot-XXXXXX")',
      `trap 'rm -rf "$profile"' EXIT`,
      'chromium --headless=new --user-data-dir="$profile" --remote-debugging-port=9222 http://127.0.0.1:4173 &',
      `cdp_send '{"method":"Page.addScriptToEvaluateOnNewDocument","params":{"source":"Element.prototype.requestPointerLock = () => Promise.resolve();"}}'`,
    ]),
    "",
  );
});

test("checkBrowserAutomation understands split capture packages while still refusing unguarded page owners", () => {
  const captureManifest = {
    "capabilities/capture/command/package.json": '{"name":"@melodic-software/capture"}',
  };
  const guardModule =
    "export function pretendPointerLock() { Element.prototype.requestPointerLock = () => Promise.resolve(); }\n";
  const guardedCapture =
    'import { pretendPointerLock } from "./pretend-pointer-lock.ts";\nexport async function run(browser) { const ctx = await browser.newContext(); await ctx.addInitScript(pretendPointerLock); }\n';
  const adapter =
    'import { chromium } from "playwright-core";\nexport const open = () => chromium.launch({ channel: "chromium" });\n';

  assert.equal(
    checkScripts({
      ...captureManifest,
      "capabilities/capture/command/browsers/local-chromium.ts": adapter,
      "capabilities/capture/command/page-capture.ts": guardedCapture,
      "capabilities/capture/command/pretend-pointer-lock.ts": guardModule,
    }),
    "",
  );

  assert.match(
    checkScripts({
      ...captureManifest,
      "capabilities/capture/command/browsers/local-chromium.ts": adapter,
      "capabilities/capture/command/page-capture.ts":
        "export async function run(browser) { const ctx = await browser.newContext(); await ctx.addInitScript(() => {}); }\n",
    }),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScripts({
      ...captureManifest,
      "capabilities/capture/command/page-capture.ts": guardedCapture,
      "capabilities/capture/command/pretend-pointer-lock.ts": guardModule,
      "capabilities/capture/command/unguarded.ts":
        'import { chromium } from "playwright-core";\nconst b = await chromium.launch({ headless: true });\nawait b.newPage();\n',
    }),
    /unguarded\.ts automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { hostBrowserProfilePattern } from "../browser-isolation.ts";
import { Report } from "../report.ts";
import { house, type Repository } from "../repository.ts";
import { Selection } from "../selection.ts";
import { put } from "../try-rules.ts";
import { checkBrowserAutomation } from "./browser-automation.ts";

const refusedWindowsFolders = [
  "AppData/Local/Google/Chrome/User Data",
  "AppData/Local/Google/Chrome Beta/User Data",
  "AppData/Local/Google/Chrome Dev/User Data",
  "AppData/Local/Google/Chrome SxS/User Data",
  "AppData/Local/Microsoft/Edge/User Data",
  "AppData/Local/Microsoft/Edge Beta/User Data",
  "AppData/Local/Microsoft/Edge Dev/User Data",
  "AppData/Local/Microsoft/Edge SxS/User Data",
  "AppData/Local/Chromium/User Data",
];

function spellingsOf(folder: string): string[] {
  return [folder, `${folder}/Default`]
    .flatMap((path) => [path, path.toLowerCase(), path.toUpperCase()])
    .flatMap((path) => [path, path.replaceAll("/", "\\")]);
}

for (const folder of [...refusedWindowsFolders, ".config/google-chrome", ".config/chromium"]) {
  test(`hostBrowserProfilePattern matches ${folder}`, () => {
    for (const profileDir of spellingsOf(folder)) {
      assert.match(profileDir, hostBrowserProfilePattern);
    }
  });
}

test("hostBrowserProfilePattern leaves the Windows folder of Chrome for Testing alone", () => {
  for (const profileDir of spellingsOf("AppData/Local/Google/Chrome for Testing/User Data")) {
    assert.doesNotMatch(profileDir, hostBrowserProfilePattern);
  }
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
    const selection = Selection.everything;
    checkBrowserAutomation({ root, files: Object.keys(files), selection } as Repository, report);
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
    checkScript("libraries/kites/browser/capture.ts", [
      importsPlaywright,
      "const browser = await chromium.launch({ headless: false });",
      "const context = await browser.newContext();",
      guardInOneLine,
    ]),
    /launches a visible browser window by default/,
  );

  assert.match(
    checkScript("libraries/kites/browser/capture.ts", [
      importsPlaywright,
      "const browser = await chromium.launch({ headless: true });",
      "await browser.close();",
    ]),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript("libraries/kites/browser/capture.ts", [
      importsPlaywright,
      "const browser = await chromium.launch({ headless: true });",
      "const page = await browser.newPage();",
      "await page.evaluate(() => document.body.requestPointerLock());",
      "await browser.close();",
    ]),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript("libraries/kites/browser/capture.sh", [
      "#!/usr/bin/env bash",
      'profile=$(mktemp -d "$TMPDIR/shot-XXXXXX")',
      `trap 'rm -rf "$profile"' EXIT`,
      "# Page init stubs requestPointerLock before capture.",
      'chromium --headless=new --user-data-dir="$profile" http://127.0.0.1:4173',
    ]),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScript("libraries/kites/browser/capture.ts", [
      importsPlaywright,
      'const profile = ".config/google-chrome";',
      "const context = await chromium.launchPersistentContext(profile, { headless: true });",
      guardInOneLine,
    ]),
    /points browser automation at a host browser profile/,
  );

  assert.match(
    checkScript("libraries/kites/browser/capture.ts", [
      importsPlaywright,
      'const profile = ".work/shared-profile";',
      "const context = await chromium.launchPersistentContext(profile, { headless: true });",
      ...guardInThreeLines,
      "await context.close();",
    ]),
    /passes a persistent profile path to launchPersistentContext without a recognized per-run temporary directory/,
  );

  assert.match(
    checkScript("libraries/kites/browser/capture.sh", [
      "#!/usr/bin/env bash",
      "chromium http://127.0.0.1:4173",
      "",
    ]),
    /launches a browser binary without --headless/,
  );

  assert.match(
    checkScript("libraries/kites/browser/capture.ts", [
      'import { spawn } from "node:child_process";',
      'spawn("chromium", ["http://127.0.0.1:4173"]);',
      "",
    ]),
    /launches a browser binary without --headless/,
  );
});

test("checkBrowserAutomation accepts isolated headless Playwright and CDP-guarded shell scripts", () => {
  assert.equal(
    checkScript("libraries/kites/browser/capture.ts", [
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
    checkScript("libraries/kites/browser/capture.sh", [
      "#!/usr/bin/env bash",
      'profile=$(mktemp -d "$TMPDIR/shot-XXXXXX")',
      `trap 'rm -rf "$profile"' EXIT`,
      'chromium --headless=new --user-data-dir="$profile" --remote-debugging-port=9222 http://127.0.0.1:4173 &',
      `cdp_send '{"method":"Page.addScriptToEvaluateOnNewDocument","params":{"source":"Element.prototype.requestPointerLock = () => Promise.resolve();"}}'`,
    ]),
    "",
  );
});

test("only the window for a person may be visible, however another file starts its browser", () => {
  const headedBrowser = "libraries/browser-launcher/node/headed-browser.ts";
  const startVisibly = ["startLocalChromium({ headless: false }, cleanUp);"];
  assert.equal(checkScript(headedBrowser, startVisibly), "");
  assert.match(
    checkScript("libraries/browser-launcher/node/preview.ts", startVisibly),
    /preview\.ts launches a visible browser window by default/,
  );
  assert.match(
    checkScript(headedBrowser, [
      'chromium.launchPersistentContext(".config/google-chrome", { headless: false });',
    ]),
    /points browser automation at a host browser profile/,
  );
});

test("importing the shared pointer lock guard alone does not install it", () => {
  const check = (script: string) =>
    checkScript("libraries/fixtures/node/open.ts", [
      'import { pretendPointerLock } from "@melodic-software/browser-launcher/fake-pointer-lock.ts";',
      "const browser = await chromium.launch();",
      "const page = await browser.newPage();",
      `await page.addInitScript(${script});`,
    ]);
  assert.equal(check("pretendPointerLock"), "");
  assert.match(check("() => {}"), /without guarding/);
});

test("checkBrowserAutomation understands split capture packages while still refusing unguarded page owners", () => {
  const captureManifest = {
    "modules/capture/package.json": '{"name":"@melodic-software/capture"}',
  };
  const guardModule =
    "export function pretendPointerLock() { Element.prototype.requestPointerLock = () => Promise.resolve(); }\n";
  const guardedCapture =
    'import { pretendPointerLock } from "./fake-pointer-lock.ts";\nexport async function run(browser) { const ctx = await browser.newContext(); await ctx.addInitScript(pretendPointerLock); }\n';
  const adapter =
    'import { chromium } from "playwright-core";\nexport const open = () => chromium.launch({ channel: "chromium" });\n';

  assert.equal(
    checkScripts({
      ...captureManifest,
      "modules/capture/commands/browsers/local-chromium.ts": adapter,
      "modules/capture/commands/page-capture.ts": guardedCapture,
      "modules/capture/commands/fake-pointer-lock.ts": guardModule,
    }),
    "",
  );

  assert.match(
    checkScripts({
      ...captureManifest,
      "modules/capture/commands/browsers/local-chromium.ts": adapter,
      "modules/capture/commands/page-capture.ts":
        "export async function run(browser) { const ctx = await browser.newContext(); await ctx.addInitScript(() => {}); }\n",
    }),
    /automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );

  assert.match(
    checkScripts({
      ...captureManifest,
      "modules/capture/commands/page-capture.ts": guardedCapture,
      "modules/capture/commands/fake-pointer-lock.ts": guardModule,
      "modules/capture/commands/unguarded.ts":
        'import { chromium } from "playwright-core";\nconst b = await chromium.launch({ headless: true });\nawait b.newPage();\n',
    }),
    /unguarded\.ts automates a browser without guarding Element\.prototype\.requestPointerLock/,
  );
});

const card = "tools/kites/commands/judge-kites.tool.json";
const unasked = /judge-kites\.tool\.json may open a page unasked: the default of openBrowser is /;

test("checkBrowserAutomation refuses a command that may open a page unasked", () => {
  for (const value of [true, "true", null, undefined]) {
    const openBrowser = { type: "boolean", default: value };
    assert.match(checkScripts({ [card]: JSON.stringify({ settings: { openBrowser } }) }), unasked);
    const input = { properties: { openBrowser } };
    assert.match(checkScripts({ [card]: JSON.stringify({ input }) }), unasked);
  }
});

test("checkBrowserAutomation accepts a command that opens a page only when it is asked to", () => {
  const openBrowser = { type: "boolean", default: false };
  for (const content of [{ settings: { openBrowser } }, { input: { properties: {} } }]) {
    assert.equal(checkScripts({ [card]: JSON.stringify(content) }), "");
  }
});

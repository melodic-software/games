import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";

import {
  browserLaunchOptions,
  createIsolatedProfileDir,
  pointerLockGuardScript,
} from "./browser-isolation.ts";
import { house } from "./repository.ts";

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

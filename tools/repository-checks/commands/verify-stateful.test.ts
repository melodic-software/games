import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import { startStarterServer, verifyHttpContracts } from "./verify-stateful.ts";

test("starter stateful verification server serves stripped TypeScript, HTML, and SVG while rejecting traversal", async () => {
  const starterDir = path.resolve(import.meta.dirname, "..", "create-game", "templates", "browser");
  const server = await startStarterServer(starterDir);
  try {
    const checks = await verifyHttpContracts(server.baseUrl);
    assert.equal(checks.length, 3);
    for (const check of checks) {
      assert.equal(check.ok, true, `${check.name} failed: ${check.detail}`);
    }

    const mainJs = await fetch(`${server.baseUrl}/main.ts`);
    const jsText = await mainJs.text();
    assert.match(jsText, /requestAnimationFrame/u);
    assert.doesNotMatch(jsText, /: void\b/u);

    const traversal = await fetch(`${server.baseUrl}/..%2f..%2f..%2fpackage.json`);
    assert.equal(traversal.status, 404);
  } finally {
    await server.close();
  }
});

test("SIGTERM during Chromium startup terminates the browser child and removes its isolated profile", {
  skip: process.platform === "win32",
}, async () => {
  const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-stateful-sigterm-"));
  const tempProfilesRoot = path.join(sandboxDir, "tmp");
  const evidenceDir = path.join(sandboxDir, "evidence");
  const pidFile = path.join(sandboxDir, "fake-chrome.pid");
  const fakeChrome = path.join(sandboxDir, "fake-chrome.sh");
  fs.mkdirSync(tempProfilesRoot, { recursive: true });
  fs.writeFileSync(fakeChrome, `#!/bin/sh\necho $$ > "${pidFile}"\nexec sleep 30\n`, {
    mode: 0o755,
  });

  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  const scriptPath = path.join(import.meta.dirname, "verify-stateful.ts");
  const verifier = spawn(process.execPath, [scriptPath], {
    cwd: repoRoot,
    env: {
      ...process.env,
      CHROME_BIN: fakeChrome,
      TMPDIR: tempProfilesRoot,
      STATEFUL_VERIFY_EVIDENCE_DIR: evidenceDir,
    },
    stdio: "ignore",
  });

  let fakePid: number | null = null;
  try {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (fs.existsSync(pidFile)) {
        const raw = fs.readFileSync(pidFile, "utf8").trim();
        if (/^\d+$/u.test(raw)) {
          fakePid = Number(raw);
          break;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(fakePid !== null, "fake Chromium process did not start");

    verifier.kill("SIGTERM");
    const exitCode = await new Promise<number | null>((resolve) => {
      verifier.once("exit", (code) => resolve(code));
    });
    assert.equal(exitCode, 143);

    let childAlive = true;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        process.kill(fakePid, 0);
        await new Promise((resolve) => setTimeout(resolve, 25));
      } catch {
        childAlive = false;
        break;
      }
    }
    assert.equal(childAlive, false, "fake Chromium child process survived SIGTERM");

    const remainingProfiles = fs
      .readdirSync(tempProfilesRoot)
      .filter((entry) => entry.startsWith("browser-profile-"));
    assert.deepEqual(remainingProfiles, []);
  } finally {
    if (verifier.exitCode === null && !verifier.killed) {
      verifier.kill("SIGKILL");
    }
    if (fakePid !== null) {
      try {
        process.kill(fakePid, "SIGKILL");
      } catch {
        void 0;
      }
    }
    fs.rmSync(sandboxDir, { recursive: true, force: true });
  }
});

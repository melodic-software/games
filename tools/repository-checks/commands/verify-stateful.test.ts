import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import {
  runBrowserVerification,
  startStarterServer,
  verifyHttpContracts,
} from "./verify-stateful.ts";

test("starter stateful verification server serves stripped TypeScript, HTML, and SVG", async () => {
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
  } finally {
    await server.close();
  }
});

test("starter server rejects symlinks escaping its root while serving normal files", {
  skip: process.platform === "win32",
}, async () => {
  const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-stateful-root-"));
  const rootDir = path.join(sandboxDir, "root");
  const outsideFile = path.join(sandboxDir, "secret.txt");
  fs.mkdirSync(rootDir, { recursive: true });
  fs.writeFileSync(path.join(rootDir, "index.html"), "<!doctype html><p>ok</p>", "utf8");
  fs.writeFileSync(outsideFile, "outside", "utf8");
  fs.symlinkSync(outsideFile, path.join(rootDir, "escape.txt"));

  const server = await startStarterServer(rootDir);
  try {
    const okRes = await fetch(`${server.baseUrl}/index.html`);
    assert.equal(okRes.status, 200);
    assert.match(await okRes.text(), /<p>ok<\/p>/u);

    const escapeRes = await fetch(`${server.baseUrl}/escape.txt`);
    assert.equal(escapeRes.status, 404);
  } finally {
    await server.close();
    fs.rmSync(sandboxDir, { recursive: true, force: true });
  }
});

function isProcessRunningNonZombie(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === "linux") {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      const state = stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3);
      return state !== "Z";
    } catch {
      return false;
    }
  }
  return true;
}

test("a browser that starts and then never answers ends the check, and leaves nothing behind", {
  skip: process.platform === "win32",
  timeout: 10_000,
}, async (context) => {
  const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-stateful-silent-"));
  const profilesBefore = process.env["TMPDIR"];
  process.env["TMPDIR"] = path.join(sandboxDir, "tmp");
  context.after(() => {
    if (profilesBefore === undefined) {
      delete process.env["TMPDIR"];
    } else {
      process.env["TMPDIR"] = profilesBefore;
    }
    fs.rmSync(sandboxDir, { recursive: true, force: true });
  });
  const pidFile = path.join(sandboxDir, "silent-chrome.pid");
  const silentChrome = path.join(sandboxDir, "silent-chrome.cjs");
  fs.writeFileSync(
    silentChrome,
    `#!${process.execPath}
require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
const server = require("node:http").createServer(() => {});
server.listen(0, "127.0.0.1", () => {
  console.error("DevTools listening on ws://127.0.0.1:" + server.address().port + "/devtools");
});
`,
    { mode: 0o755 },
  );
  await assert.rejects(
    runBrowserVerification({
      baseUrl: "http://127.0.0.1:1",
      chromeBin: silentChrome,
      evidenceDir: sandboxDir,
      limitMilliseconds: 1_500,
    }),
    /not done after 1\.5 seconds/u,
  );
  assert.equal(isProcessRunningNonZombie(Number(fs.readFileSync(pidFile, "utf8"))), false);
  assert.deepEqual(fs.readdirSync(path.join(sandboxDir, "tmp")), []);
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
      if (!isProcessRunningNonZombie(fakePid)) {
        childAlive = false;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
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

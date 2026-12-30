import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import { checkStarterPage } from "../starter-page.ts";
import { startStarterServer, verifyHttpContracts } from "./verify-stateful.ts";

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

test("a request of the starter that the browser gives up fails the check", async () => {
  const page = {
    on: (event: string, tell: (request: object) => void) => {
      if (event === "requestfailed") {
        tell({ failure: () => ({ errorText: "net::ERR_ABORTED" }) });
      }
    },
    goto: () => Promise.resolve(null),
    evaluate: () => Promise.resolve({}),
    screenshot: () => Promise.resolve(),
    keyboard: { down: () => Promise.resolve(), up: () => Promise.resolve() },
  };
  type Open = NonNullable<Parameters<typeof checkStarterPage>[0]["open"]>;
  const browser = { newContext: async () => ({ newPage: async () => page }) };
  const open = async () => browser as unknown as Awaited<ReturnType<Open>>;
  const checks = await checkStarterPage({ baseUrl: "http://starter", evidenceDir: "", open });
  const runtime = checks.find(({ name }) => name === "browser-runtime-clean");
  assert.equal(runtime?.ok, false);
  assert.match(runtime.detail, /networkErrors=2/u);
});

test("a page that never answers ends the check, and its browser is closed", {
  timeout: 10_000,
}, async () => {
  let isClosed = false;
  const silentPage = {
    on: () => undefined,
    goto: () => Promise.resolve(null),
    evaluate: () => new Promise(() => undefined),
  };
  const silentBrowser = { newContext: async () => ({ newPage: async () => silentPage }) };
  type Open = NonNullable<Parameters<typeof checkStarterPage>[0]["open"]>;
  const open = async (cleanUp: AsyncDisposableStack) => {
    cleanUp.defer(() => {
      isClosed = true;
    });
    return silentBrowser as unknown as Awaited<ReturnType<Open>>;
  };
  const check = checkStarterPage({
    baseUrl: "http://127.0.0.1:1",
    evidenceDir: os.tmpdir(),
    open,
    limitMilliseconds: 500,
  });
  await assert.rejects(check, /not done after 0\.5 seconds/u);
  assert.equal(isClosed, true);
});

const chromiumIn = (folder: string): string =>
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      "const { chromium } = await import(process.argv[1]); console.log(chromium.executablePath());",
      import.meta.resolve("playwright-core"),
    ],
    {
      encoding: "utf8",
      env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: folder },
    },
  ).trim();

test("SIGTERM during Chromium startup leaves no browser and no profile behind", {
  skip: process.platform === "win32",
  timeout: 10_000,
}, async () => {
  const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-stateful-sigterm-"));
  const tempProfilesRoot = path.join(sandboxDir, "tmp");
  const evidenceDir = path.join(sandboxDir, "evidence");
  const pidFile = path.join(sandboxDir, "fake-chrome.pid");
  const browsersRoot = path.join(sandboxDir, "browsers");
  const fakeChrome = chromiumIn(browsersRoot);
  fs.mkdirSync(tempProfilesRoot, { recursive: true });
  fs.mkdirSync(path.dirname(fakeChrome), { recursive: true });
  fs.writeFileSync(fakeChrome, `#!/bin/sh\necho $$ > "${pidFile}"\nsleep 30\nexit 1\n`, {
    mode: 0o755,
  });

  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  const scriptPath = path.join(import.meta.dirname, "verify-stateful.ts");
  const verifier = spawn(process.execPath, [scriptPath], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PLAYWRIGHT_BROWSERS_PATH: browsersRoot,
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

    assert.deepEqual(fs.readdirSync(tempProfilesRoot), []);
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

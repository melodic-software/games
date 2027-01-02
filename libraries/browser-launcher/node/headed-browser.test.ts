import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { startLocalChromium } from "./browsers/local-chromium.ts";
import { joinHeadedBrowser } from "./headed-browser.ts";
import { findNewestChromium, whyNoChromium } from "./newest-chromium.ts";
import { environmentWithoutScreen } from "./without-screen.ts";

const POLL_MS = 100;
const PATIENCE_MS = 15_000;
const CLOSING_MS = 1000;

function whyNoWindow(): string | false {
  const lock = "/proc/sys/kernel/apparmor_restrict_unprivileged_userns";
  if (existsSync(lock) && readFileSync(lock, "utf8").trim() === "1") {
    return "This system lets no program start the sandbox of Chromium";
  }
  return process.platform === "linux"
    ? whyNoChromium({ headed: true })
    : "A window without a screen needs Linux";
}

function installChromiumWithoutScreen(folder: string): void {
  const chromium = findNewestChromium({ headed: true }) ?? "";
  const path = join(folder, chromium.slice(chromium.lastIndexOf("chromium-")));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\nexec "${chromium}" --ozone-platform=headless "$@"\n`, {
    mode: 0o755,
  });
}

async function findFreePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

const isRunningIn = (folder: string): boolean =>
  spawnSync("pgrep", ["-f", "--", folder]).status === 0;

async function becomesEmpty(folder: string): Promise<boolean> {
  const isEmpty = () => !isRunningIn(folder) && readdirSync(folder).length === 0;
  const deadline = Date.now() + PATIENCE_MS;
  while (!isEmpty() && Date.now() < deadline) {
    await wait(POLL_MS);
  }
  return isEmpty();
}

const openOn = (release: string): string => `import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
os.release = () => "${release}";
syncBuiltinESMExports();
const { startHeadedBrowser } = await import(${JSON.stringify(import.meta.resolve("./headed-browser.ts"))});
await using cleanUp = new AsyncDisposableStack();
const { browser, name } = await startHeadedBrowser(cleanUp).catch(({ message }) => {
  console.log("No window. " + message);
  process.exit();
});
const page = await browser.newPage();
console.log(name + await page.evaluate(() => navigator.userAgent + document.body.requestPointerLock));
await new Promise(() => setInterval(() => undefined, 1000));`;

function installStandInsForWindows(folder: string): string {
  const starts = join(folder, "starts");
  const programs = {
    "cmd.exe": `echo "${folder}"`,
    wslpath: 'echo "$2"',
    "pwsh.exe": `echo "$@" >> "${starts}"; echo "It is being updated." >&2`,
  };
  for (const [name, does] of Object.entries(programs)) {
    writeFileSync(join(folder, name), `#!/bin/sh\n${does}\n`, { mode: 0o755 });
  }
  return starts;
}

for (const [computer, hasWindows, reason] of [
  [
    "whose Chrome does not start",
    true,
    /^No window\. Chrome on Windows closed .* It is being updated\.$/m,
  ],
  ["that reaches no Windows", false, /^No window\. .*cmd\.exe is not on PATH\. Make it available/m],
] as const) {
  test(`On a WSL ${computer}, Edge or a browser of Linux came and nobody said why.`, {
    skip: whyNoWindow(),
  }, () => {
    using cleanUp = new DisposableStack();
    const workshop = mkdtempSync(join(tmpdir(), "windows-"));
    cleanUp.defer(() => rmSync(workshop, { recursive: true, force: true, maxRetries: 10 }));
    installChromiumWithoutScreen(join(workshop, "browsers"));
    const windows = join(workshop, "windows");
    const { PATH: path } = environmentWithoutScreen;
    mkdirSync(windows);
    const starts = installStandInsForWindows(windows);
    const { stdout, stderr } = spawnSync(
      process.execPath,
      ["--input-type=module", "--eval", openOn("6.18.0-microsoft-standard-WSL2")],
      {
        env: {
          ...environmentWithoutScreen,
          DISPLAY: ":none",
          PATH: hasWindows ? [windows, path].join(delimiter) : path,
          PLAYWRIGHT_BROWSERS_PATH: join(workshop, "browsers"),
        },
        encoding: "utf8",
        timeout: PATIENCE_MS,
      },
    );
    assert.match(stdout, reason, stderr);
    const started = existsSync(starts) ? readFileSync(starts, "utf8") : "";
    const files = [...started.matchAll(/-File (\w+\.exe)/g)];
    assert.deepEqual(
      files.map(([, file]) => file),
      hasWindows ? ["chrome.exe"] : [],
    );
  });
}

test("a window is visible, and nothing of it is left after kill -9", {
  skip: whyNoWindow(),
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const workshop = mkdtempSync(join(tmpdir(), "person-"));
  cleanUp.defer(() => rmSync(workshop, { recursive: true, force: true, maxRetries: 10 }));
  installChromiumWithoutScreen(join(workshop, "browsers"));
  const scratch = join(workshop, "scratch");
  mkdirSync(scratch);
  const owner = spawn(
    process.execPath,
    ["--input-type=module", "--eval", openOn("6.18.0-generic")],
    {
      env: {
        ...environmentWithoutScreen,
        DISPLAY: ":none",
        PLAYWRIGHT_BROWSERS_PATH: join(workshop, "browsers"),
        TMPDIR: scratch,
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  cleanUp.defer(async () => {
    owner.kill("SIGKILL");
    await becomesEmpty(scratch);
  });
  const { value } = await owner.stdout[Symbol.asyncIterator]().next();
  const browser = String(value);
  assert.match(browser, /^Chromium on this computer/);
  assert.doesNotMatch(browser, /Headless/);
  assert.match(browser, /native code/);
  assert.ok(isRunningIn(scratch));

  owner.kill("SIGKILL");
  assert.ok(await becomesEmpty(scratch), `Left behind: ${readdirSync(scratch)}`);
});

test("a browser that was joined keeps its settings and stays open", {
  skip: whyNoChromium(),
}, async () => {
  await using person = new AsyncDisposableStack();
  const port = await findFreePort();
  const args = [`--remote-debugging-port=${port}`, "--force-prefers-reduced-motion"];
  const own = await startLocalChromium({ args }, person);
  const session = await own.newBrowserCDPSession();
  await session.send("Target.createTarget", { url: "about:blank" });

  const cleanUp = new AsyncDisposableStack();
  const joined = await joinHeadedBrowser(`http://127.0.0.1:${port}`, cleanUp);
  const page = joined.contexts()[0]?.pages()[0];
  assert.ok(await page?.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches));
  await cleanUp.disposeAsync();

  assert.ok(!joined.isConnected());
  await wait(CLOSING_MS);
  assert.ok(own.isConnected());
});

test("a browser of a Playwright session was joined, and stays open with its page", {
  skip: whyNoChromium(),
}, async () => {
  await using person = new AsyncDisposableStack();
  const own = await startLocalChromium({}, person);
  const page = await own.newPage();
  await page.setContent("<title>Kites</title>");
  const { endpoint } = await own.bind("kites");

  const cleanUp = new AsyncDisposableStack();
  const joined = await joinHeadedBrowser(endpoint, cleanUp);
  assert.equal(await joined.contexts()[0]?.pages()[0]?.title(), "Kites");
  await cleanUp.disposeAsync();

  assert.ok(!joined.isConnected());
  await wait(CLOSING_MS);
  assert.equal(await page.title(), "Kites");
});

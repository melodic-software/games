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
import { delimiter, dirname, join, relative } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { startLocalChromium, startLocalProfile } from "./browsers/local-chromium.ts";
import { browserNamed, browserNames } from "./browsers.ts";
import {
  commandPromptThatSays,
  environmentWithoutWindows,
  pretendToBeOn,
} from "./fixtures/other-computer.ts";
import { joinHeadedBrowser } from "./headed-browser.ts";
import { findNewestChromium } from "./newest-chromium.ts";

const POLL_MS = 100;
const PATIENCE_MS = 15_000;
const CLOSING_MS = 1000;
const noChromium = !findNewestChromium() && "Run: npx playwright-core install chromium";
const noHeadedChromium =
  !findNewestChromium({ headed: true }) &&
  "This test needs a headed browser. Run: npx playwright-core install chromium";
const noStandIn = process.platform !== "linux" && "The stand-ins need Linux";
const scratch = mkdtempSync(join(tmpdir(), "person-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }));

function whyNoWindow(): string | false {
  const lock = "/proc/sys/kernel/apparmor_restrict_unprivileged_userns";
  if (existsSync(lock) && readFileSync(lock, "utf8").trim() === "1") {
    return "This system lets no program start the sandbox of Chromium";
  }
  return process.platform === "linux" ? noHeadedChromium : "A window without a screen needs Linux";
}

function writeProgram(path: string, script: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

function installChromiumWithoutScreen(folder: string): void {
  const chromium = findNewestChromium({ headed: true }) ?? "";
  const path = join(folder, chromium.slice(chromium.lastIndexOf("chromium-")));
  writeProgram(path, `exec "${chromium}" --ozone-platform=headless "$@"`);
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

async function becomesEmpty({ folder, temporary }: Home, isPersistent: boolean): Promise<boolean> {
  const isEmpty = () =>
    !isRunningIn(folder) &&
    readdirSync(temporary).every(
      (name) => isPersistent && name.startsWith("playwright-artifacts-"),
    );
  const deadline = Date.now() + PATIENCE_MS;
  while (!isEmpty() && Date.now() < deadline) {
    await wait(POLL_MS);
  }
  return isEmpty();
}

const address = JSON.stringify(import.meta.resolve("./headed-browser.ts"));

interface Home {
  readonly folder: string;
  readonly env: NodeJS.ProcessEnv;
  readonly temporary: string;
  readonly persistent: string;
}

function makeHome(settings?: object | string): Home {
  const folder = mkdtempSync(join(scratch, "home-"));
  const [config, state] = [join(folder, "config"), join(folder, "state")];
  const temporary = join(folder, "temporary");
  mkdirSync(temporary);
  if (settings) {
    mkdirSync(join(config, "toolbox"), { recursive: true });
    const content =
      typeof settings === "string"
        ? settings
        : JSON.stringify({ format: "settings", version: 1, settings });
    writeFileSync(join(config, "toolbox", "settings.json"), content);
  }
  const env = { ...environmentWithoutWindows, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state };
  return { folder, env, temporary, persistent: join(state, "toolbox", "browser-user-data") };
}

for (const { title, wishes = {}, settings, debug, isPersistent = false } of [
  { title: "is temporary for every program that does not ask for the persistent profile" },
  {
    title: "is persistent for one that does",
    wishes: { persistentProfile: true },
    isPersistent: true,
  },
  { title: "is temporary in a log", wishes: { persistentProfile: true }, debug: "pw:api" },
  {
    title: "is temporary in a log of everything that begins alike",
    wishes: { persistentProfile: true },
    debug: "p*",
  },
  {
    title: "is temporary where the person wants no sign-ins kept",
    wishes: { persistentProfile: true },
    settings: { persistentProfile: false },
  },
]) {
  test(`a window is visible, goes away after kill -9, and its profile ${title}`, {
    skip: whyNoWindow(),
  }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const home = makeHome(settings);
    installChromiumWithoutScreen(join(home.folder, "browsers"));
    const script = `${pretendToBeOn("a Linux desktop")}
const { startHeadedBrowser } = await import(${address});
const wishes = ${JSON.stringify(wishes)};
const { context, name } = await startHeadedBrowser(new AsyncDisposableStack(), wishes);
const [page] = context.pages();
console.log(name + await page.evaluate(() => navigator.userAgent + document.body.requestPointerLock));`;
    const owner = spawn(process.execPath, ["--input-type=module", "--eval", script], {
      env: {
        ...home.env,
        DEBUG: debug ?? "",
        PLAYWRIGHT_BROWSERS_PATH: join(home.folder, "browsers"),
        TMPDIR: home.temporary,
      },
      stdio: ["ignore", "pipe", "ignore"],
    });
    cleanUp.defer(async () => {
      owner.kill("SIGKILL");
      await becomesEmpty(home, isPersistent);
    });
    const { value } = await owner.stdout[Symbol.asyncIterator]().next();
    const browser = String(value);
    assert.match(browser, /^Chromium on this computer/);
    assert.doesNotMatch(browser, /Headless/);
    assert.match(browser, /native code/);
    assert.ok(isRunningIn(home.folder));
    assert.equal(existsSync(home.persistent), isPersistent);

    owner.kill("SIGKILL");
    assert.ok(
      await becomesEmpty(home, isPersistent),
      `Left behind: ${readdirSync(home.temporary)}`,
    );
  });
}

function openInWslWithBrokenBrowsers(settings?: object | string) {
  const home = makeHome(settings);
  const programs = join(home.folder, "programs");
  const started = join(home.folder, "started");
  writeFileSync(started, "");
  writeProgram(join(programs, "cmd.exe"), commandPromptThatSays(home.folder));
  writeProgram(join(programs, "wslpath"), 'echo "$2"');
  writeProgram(join(programs, "pwsh.exe"), `echo "$@" >> "${started}"; echo "It is broken" >&2`);
  const browsers = join(home.folder, "browsers");
  for (const place of ["chrome-linux64", "chrome-linux"]) {
    const chromium = join(browsers, "chromium-9999", place, "chrome");
    writeProgram(chromium, `echo linux >> "${started}"`);
  }
  const script = `${pretendToBeOn("WSL")}
const { startHeadedBrowser } = await import(${address});
await using cleanUp = new AsyncDisposableStack();
await startHeadedBrowser(cleanUp).catch(({ message, exitCode }) => {
  console.log(JSON.stringify({ message, exitCode }));
});`;
  const { stdout, stderr } = spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", script],
    {
      env: {
        ...home.env,
        PATH: [programs, home.env["PATH"]].join(delimiter),
        PLAYWRIGHT_BROWSERS_PATH: browsers,
      },
      encoding: "utf8",
    },
  );
  assert.ok(stdout, stderr);
  const files = [...readFileSync(started, "utf8").matchAll(/-File (\w+\.exe).*-Visible|^linux/gm)];
  return { ...JSON.parse(stdout), started: files.map(([all, file]) => file ?? all) };
}

test("in WSL a person gets Chrome of Windows or a reason, and Chromium only when they ask for it", {
  skip: noStandIn,
}, () => {
  const { message, exitCode, started } = openInWslWithBrokenBrowsers();
  assert.deepEqual(started, ["chrome.exe"]);
  assert.equal(exitCode, 3);
  assert.match(message, /Tried: Chrome on Windows\./);
  assert.match(message, /Chrome on Windows closed before it was ready\. It is broken/);
  assert.match(message, /setting headedBrowsers .*local-chromium, windows-chrome\./);

  const asked = openInWslWithBrokenBrowsers({ headedBrowsers: ["local-chromium"] });
  assert.deepEqual(asked.started, ["linux"]);
  assert.match(asked.message, /Tried: Chromium on this computer\./);
});

test("a wrong setting is refused before anything starts", { skip: noStandIn }, () => {
  for (const [settings, reason] of [
    [{ headedBrowsers: ["windows-edge"] }, /windows-edge.*: local-chromium, windows-chrome\./],
    [{ headedBrowsers: [] }, /has to list browsers/],
    [{ headedBrowsers: "windows-chrome" }, /has to list browsers/],
    [{ persistentProfile: "no" }, /true or false/],
    ["null", /settings\.json has to hold an object/],
    ["no JSON", /settings\.json has to hold an object/],
    ["[]", /settings\.json has to hold an object/],
    ['{"persistentProfile": false}', /with the settings in it/],
  ] as const) {
    const { message, exitCode, started } = openInWslWithBrokenBrowsers(settings);
    assert.match(message, reason);
    assert.equal(exitCode, 2);
    assert.deepEqual(started, []);
  }
});

test("a browser for programs has no way to a window or to the sign-ins of a person", async () => {
  for (const name of browserNames()) {
    const adapter = await browserNamed(name);
    assert.ok(!("headed" in adapter || "persistentProfile" in adapter), name);
  }
  const library = dirname(import.meta.dirname);
  const { exports: doors } = JSON.parse(readFileSync(join(library, "package.json"), "utf8"));
  const seen = new Set<string>();
  const follow = (path: string): void => {
    if (!seen.has(path)) {
      seen.add(path);
      const imports = readFileSync(path, "utf8").matchAll(
        /(?:from |import\(|import\.meta\.resolve\()"(\.[^"]+)"/g,
      );
      [...imports].forEach(([, target = ""]) => void follow(join(dirname(path), target)));
    }
  };
  const { ".": _index, ...others } = doors as Record<string, string>;
  const adapters = browserNames().map((name) => join("node", "browsers", `${name}.ts`));
  [...Object.values(others), ...adapters].forEach((path) => void follow(join(library, path)));
  assert.ok(seen.size > adapters.length);
  assert.deepEqual(
    [...seen].filter((path) => /persistent-profile|headed-browser/.test(relative(library, path))),
    [],
  );
});

test("A hidden window could take the real mouse.", { skip: noChromium }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const browser = await startLocalProfile({}, cleanUp);
  const page = browser.contexts()[0]?.pages()[0];
  await page?.goto("about:blank");
  const lock = await page?.evaluate(() => String(document.body.requestPointerLock));
  assert.ok(lock);
  assert.doesNotMatch(lock, /native code/);
});

test("a browser that was joined keeps its settings and stays open", {
  skip: noChromium,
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

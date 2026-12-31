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

import { startLocalChromium } from "./browsers/local-chromium.ts";
import { browserNamed, browserNames } from "./browsers.ts";
import { environmentWithoutWindows, pretendToBeOn } from "./fixtures/other-computer.ts";
import { findNewestChromium } from "./newest-chromium.ts";
import { folderOfPerson, openFolder, writeSnapshot } from "./sign-ins/snapshots.ts";
import { joinWindowOfPerson } from "./window-for-person.ts";

const POLL_MS = 100;
const PATIENCE_MS = 15_000;
const CLOSING_MS = 1000;
const noChromium = !findNewestChromium() && "Run: npx playwright-core install chromium";
const noStandIn = process.platform !== "linux" && "The stand-ins need Linux";
const scratch = mkdtempSync(join(tmpdir(), "person-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }));

function whyNoWindow(): string | false {
  const lock = "/proc/sys/kernel/apparmor_restrict_unprivileged_userns";
  if (existsSync(lock) && readFileSync(lock, "utf8").trim() === "1") {
    return "This system lets no program start the sandbox of Chromium";
  }
  return process.platform === "linux" ? noChromium : "A window without a screen needs Linux";
}

function writeProgram(path: string, script: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

function installChromiumWithoutScreen(folder: string): void {
  const chromium = findNewestChromium() ?? "";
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

async function becomesEmpty(folder: string): Promise<boolean> {
  const isEmpty = () => !isRunningIn(folder) && readdirSync(folder).length === 0;
  const deadline = Date.now() + PATIENCE_MS;
  while (!isEmpty() && Date.now() < deadline) {
    await wait(POLL_MS);
  }
  return isEmpty();
}

const address = JSON.stringify(import.meta.resolve("./window-for-person.ts"));

interface Home {
  readonly folder: string;
  readonly env: NodeJS.ProcessEnv;
  readonly signIns: string;
}

function makeHome(settings?: object): Home {
  const folder = mkdtempSync(join(scratch, "home-"));
  const [config, state] = [join(folder, "config"), join(folder, "state")];
  if (settings) {
    mkdirSync(join(config, "toolbox"), { recursive: true });
    const document = { format: "settings", version: 1, settings };
    writeFileSync(join(config, "toolbox", "settings.json"), JSON.stringify(document));
  }
  const env = { ...environmentWithoutWindows, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state };
  return { folder, env, signIns: folderOfPerson(env) };
}

const keptCookie = {
  name: "stay",
  value: "my-secret",
  domain: "a.test",
  path: "/",
  expires: -1,
  httpOnly: true,
  secure: false,
  sameSite: "Lax",
};

for (const { title, wishes = {}, settings, debug, isGiven = false } of [
  { title: "has no sign-ins, as every program that does not ask for them" },
  { title: "has them where a command asks for them", wishes: { withSignIns: true }, isGiven: true },
  { title: "has none in a log", wishes: { withSignIns: true }, debug: "pw:api" },
  {
    title: "has none in a log of everything that begins alike",
    wishes: { withSignIns: true },
    debug: "p*",
  },
  {
    title: "has none where the person wants none",
    wishes: { withSignIns: true },
    settings: { keepSignIns: false },
  },
]) {
  test(`a window is visible, goes away after kill -9, and ${title}`, {
    skip: whyNoWindow(),
  }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const home = makeHome(settings);
    const temporary = join(home.folder, "temporary");
    mkdirSync(temporary);
    installChromiumWithoutScreen(join(home.folder, "browsers"));
    openFolder(home.signIns);
    writeSnapshot(home.signIns, "a.test", JSON.stringify({ cookies: [keptCookie], origins: [] }));
    const script = `${pretendToBeOn("a Linux desktop")}
const { startWindowForPerson } = await import(${address});
const wishes = ${JSON.stringify(wishes)};
const { context, name } = await startWindowForPerson(new AsyncDisposableStack(), wishes);
const [page] = context.pages();
const cookies = await context.cookies();
console.log(name + await page.evaluate(() => navigator.userAgent + document.body.requestPointerLock) + cookies.length + " cookies");`;
    const owner = spawn(process.execPath, ["--input-type=module", "--eval", script], {
      env: {
        ...home.env,
        DEBUG: debug ?? "",
        PLAYWRIGHT_BROWSERS_PATH: join(home.folder, "browsers"),
        TMPDIR: temporary,
      },
      stdio: ["ignore", "pipe", "ignore"],
    });
    cleanUp.defer(async () => {
      owner.kill("SIGKILL");
      await becomesEmpty(temporary);
    });
    const { value } = await owner.stdout[Symbol.asyncIterator]().next();
    const browser = String(value);
    assert.match(browser, /^Chromium on this computer/);
    assert.doesNotMatch(browser, /Headless/);
    assert.match(browser, /native code/);
    assert.ok(isRunningIn(temporary));
    assert.match(browser, isGiven ? /1 cookies/ : /0 cookies/);

    owner.kill("SIGKILL");
    assert.ok(await becomesEmpty(temporary), `Left behind: ${readdirSync(temporary)}`);
  });
}

function openInWslWithBrokenBrowsers(settings?: object) {
  const home = makeHome(settings);
  const programs = join(home.folder, "programs");
  const started = join(home.folder, "started");
  writeFileSync(started, "");
  writeProgram(join(programs, "cmd.exe"), `echo "${home.folder}"`);
  writeProgram(join(programs, "wslpath"), 'echo "$2"');
  writeProgram(join(programs, "pwsh.exe"), `echo "$@" >> "${started}"; echo "It is broken" >&2`);
  const browsers = join(home.folder, "browsers");
  for (const place of ["chrome-linux64", "chrome-linux"]) {
    const chromium = join(browsers, "chromium-9999", place, "chrome");
    writeProgram(chromium, `echo linux >> "${started}"`);
  }
  const script = `${pretendToBeOn("WSL")}
const { startWindowForPerson } = await import(${address});
await using cleanUp = new AsyncDisposableStack();
await startWindowForPerson(cleanUp).catch(({ message, exitCode }) => {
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

test("in WSL a person gets a browser of Windows or a reason, never one of Linux", {
  skip: noStandIn,
}, () => {
  const { message, exitCode, started } = openInWslWithBrokenBrowsers();
  assert.deepEqual(started, ["chrome.exe", "msedge.exe"]);
  assert.equal(exitCode, 3);
  assert.match(message, /Tried: Chrome on Windows, Edge on Windows\./);
  assert.match(message, /Chrome on Windows closed before it was ready\. It is broken/);
  assert.match(message, /Edge on Windows closed before it was ready\. It is broken/);
  assert.match(message, /browsersForPerson/);
});

test("the settings say which browser comes first", { skip: noStandIn }, () => {
  const { started } = openInWslWithBrokenBrowsers({
    browsersForPerson: ["windows-edge", "windows-chrome"],
  });
  assert.deepEqual(started, ["msedge.exe", "chrome.exe"]);
});

test("a wrong setting is refused before anything starts", { skip: noStandIn }, () => {
  for (const [settings, reason] of [
    [{ browsersForPerson: ["local-chromium"] }, /local-chromium.*windows-chrome, windows-edge\./],
    [{ browsersForPerson: [] }, /has to list browsers/],
    [{ browsersForPerson: "windows-edge" }, /has to list browsers/],
    [{ keepSignIns: "no" }, /true or false/],
  ] as const) {
    const { message, exitCode, started } = openInWslWithBrokenBrowsers(settings);
    assert.match(message, reason);
    assert.equal(exitCode, 2);
    assert.deepEqual(started, []);
  }
});

test("a browser for programs has no way to a window or to the sign-ins of a person", async () => {
  for (const name of browserNames()) {
    assert.ok(!("forPerson" in (await browserNamed(name))), name);
  }
  const library = dirname(import.meta.dirname);
  const { exports: doors } = JSON.parse(readFileSync(join(library, "package.json"), "utf8"));
  const seen = new Set<string>();
  const follow = (path: string): void => {
    if (!seen.has(path)) {
      seen.add(path);
      const imports = readFileSync(path, "utf8").matchAll(/(?:from|import\() ?"(\.[^"]+)"/g);
      [...imports].forEach(([, target = ""]) => void follow(join(dirname(path), target)));
    }
  };
  const { ".": _index, ...others } = doors as Record<string, string>;
  const adapters = browserNames().map((name) => join("node", "browsers", `${name}.ts`));
  [...Object.values(others), ...adapters].forEach((path) => void follow(join(library, path)));
  assert.ok(seen.size > adapters.length);
  assert.deepEqual(
    [...seen].filter((path) => /sign-ins|window-for-person/.test(relative(library, path))),
    [],
  );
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
  const joined = await joinWindowOfPerson(`http://127.0.0.1:${port}`, cleanUp);
  const page = joined.contexts()[0]?.pages()[0];
  assert.ok(await page?.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches));
  await cleanUp.disposeAsync();

  assert.ok(!joined.isConnected());
  await wait(CLOSING_MS);
  assert.ok(own.isConnected());
});

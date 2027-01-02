import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before, describe } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import type { Frame, Page } from "playwright-core";

import type { PersistentProfile } from "../browser-adapter.ts";
import { windowsChromium } from "../browsers/windows-host/chromium.ts";
import { convertPath, findWindows } from "../browsers/windows-host/launcher.ts";
import { findNewestChromium } from "../newest-chromium.ts";
import { clearEverything, clearSite } from "./clear.ts";
import { profileWithoutScreen } from "./fixtures/persistent-tool.ts";
import { openPersistentWindow } from "./open-window.ts";

const browser = process.env["PERSISTENT_BROWSER"] ?? "local-chromium";
const isLocal = browser === "local-chromium";
const starts = Number(process.env["PERSISTENT_STARTS"] ?? 3);
const patienceMs = 60_000;
const accountWaitMs = Number(process.env["PERSISTENT_ACCOUNT_WAIT_MS"] ?? 0);

const scratch = mkdtempSync(
  join(isLocal ? tmpdir() : findWindows().temporaryFolder, "persistent-"),
);
let made = 0;
async function newProfile(): Promise<PersistentProfile & { readonly parent: string }> {
  made += 1;
  const folder = join(scratch, String(made));
  const parent = isLocal ? folder : `${convertPath("-w", scratch)}\\${made}`;
  return { ...(await profileWithoutScreen(browser, parent)), parent };
}

const site = createServer(({ url, headers }, response) => {
  response.setHeader("content-type", "text/html");
  if (url === "/sign-in") {
    response.setHeader("set-cookie", ["lasting=1; Max-Age=86400", "session=1"]);
  }
  response.end(`<title>${headers.cookie ?? ""}</title>`);
});
const addressOf = (host: string): string =>
  `http://${host}:${(site.address() as AddressInfo).port}`;

before(async () => {
  await once(site.listen(0, "127.0.0.1"), "listening");
});
const everyWindow = new AsyncDisposableStack();
after(async () => {
  await everyWindow.disposeAsync();
  site.close();
  site.closeAllConnections();
  rmSync(scratch, { recursive: true, force: true, maxRetries: 50 });
});

async function open(profile: PersistentProfile) {
  const cleanUp = everyWindow.use(new AsyncDisposableStack());
  const window = await openPersistentWindow(profile, cleanUp);
  const [context] = window.contexts();
  const [page] = context?.pages() ?? [];
  assert.ok(context && page);
  return { context, page, end: () => cleanUp.disposeAsync() };
}

async function listPages({ context, page }: Awaited<ReturnType<typeof open>>): Promise<string[]> {
  const session = await context.newCDPSession(page);
  const { targetInfos } = await session.send("Target.getTargets");
  await session.detach();
  return targetInfos.filter(({ type }) => type === "page").map(({ url }) => url);
}

const isRunning = ({ folder }: PersistentProfile): boolean =>
  ["SingletonLock", "lockfile"].some((lock) =>
    lstatSync(join(folder, lock), { throwIfNoEntry: false }),
  );
const writesAfterItsLockIsGone = ({ folder }: PersistentProfile): boolean =>
  isLocal && spawnSync("pgrep", ["-f", "--", folder]).status === 0;
const hasEnded = (profile: PersistentProfile): boolean =>
  !isRunning(profile) && !writesAfterItsLockIsGone(profile);

async function untilEnded(profile: PersistentProfile): Promise<void> {
  const deadline = Date.now() + patienceMs;
  while (!hasEnded(profile) && Date.now() < deadline) {
    await pause(50);
  }
  assert.ok(hasEnded(profile), "The browser stayed open");
}

async function keepToken(frame: Frame): Promise<void> {
  await frame.evaluate(async () => {
    localStorage.setItem("token", "1");
    const opening = indexedDB.open("token");
    await new Promise((resolve) => {
      opening.onsuccess = resolve;
    });
    opening.result.close();
  });
}

async function keptIn(frame: Frame): Promise<string> {
  return frame.evaluate(async () => {
    const databases = await indexedDB.databases();
    return [document.title, localStorage.getItem("token"), databases.length].join();
  });
}

async function signIn(page: Page, host = "app.site.localhost"): Promise<void> {
  await page.goto(`${addressOf(host)}/sign-in`);
  await keepToken(page.mainFrame());
}

async function keptAt(page: Page, host = "app.site.localhost"): Promise<string> {
  await page.goto(addressOf(host));
  return keptIn(page.mainFrame());
}

async function frameInside(page: Page, outer: string, host: string): Promise<Frame> {
  await page.goto(addressOf(outer));
  await page.evaluate(
    (address) =>
      new Promise((resolve) => {
        const frame = document.createElement("iframe");
        frame.onload = resolve;
        frame.src = address;
        document.body.append(frame);
      }),
    addressOf(host),
  );
  const [, frame] = page.frames();
  assert.ok(frame);
  return frame;
}
const all = "lasting=1; session=1,1,1";
const nothing = ",,0";

const noBrowser =
  isLocal &&
  !findNewestChromium({ headed: true }) &&
  "This test needs a headed browser. Run: npx playwright-core install chromium";

describe(`the persistent profile of ${browser}`, { skip: noBrowser }, () => {
  test("a sign-in and a sign-out count in every window, also after a restart", async () => {
    const profile = await newProfile();
    const [first, second] = [await open(profile), await open(profile)];
    await signIn(first.page);
    assert.equal(await keptAt(second.page), all);
    await first.end();
    await second.end();
    await untilEnded(profile);

    const later = await open(profile);
    assert.equal(later.context.pages().length, 1);
    assert.equal(await keptAt(later.page), all);
    await later.context.clearCookies();
    await later.end();
    await untilEnded(profile);

    const last = await open(profile);
    assert.equal(await keptAt(last.page), ",1,1");
    await last.end();
    await untilEnded(profile);
  });

  test("A lost setting let no session sign-in last from then on.", async () => {
    const profile = await newProfile();
    const first = await open(profile);
    await signIn(first.page);
    await first.end();
    await untilEnded(profile);
    const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
    const isSavedIn = (file: string): boolean => {
      try {
        return read(file).session?.restore_on_startup === 1;
      } catch {
        return false;
      }
    };
    const filesWithSetting = (): string[] =>
      ["Preferences", "Secure Preferences"]
        .map((file) => join(profile.folder, "Toolbox", file))
        .filter(isSavedIn);
    for (const file of filesWithSetting()) {
      writeFileSync(file, JSON.stringify({ ...read(file), session: {} }));
    }
    assert.deepEqual(filesWithSetting(), []);

    const later = await open(profile);
    const deadline = Date.now() + patienceMs / 2;
    let saved = filesWithSetting();
    while (saved.length === 0 && Date.now() < deadline) {
      await pause(50);
      saved = filesWithSetting();
    }
    assert.equal(saved.length, 1);
    await later.end();
    await untilEnded(profile);
  });

  test("One tool saw, changed or held up the pages of another.", async () => {
    const profile = await newProfile();
    const [first, second] = [await open(profile), await open(profile)];
    await second.page.goto(addressOf("app.site.localhost"));
    await first.context.route("**", (route) => route.fulfill({ body: "taken" }));
    await first.context.addInitScript("globalThis.isTaken = true");
    first.context.on("dialog", (dialog) => dialog.accept());
    const popup = first.context.waitForEvent("page");
    await first.page.evaluate(() => void window.open("about:blank"));
    await popup;
    await first.context.newPage();
    const hanging = first.page.evaluate("while (true) {}").catch(() => "closed");
    assert.equal(first.context.pages().length, 3);
    assert.equal(second.context.pages().length, 1);

    const asked = second.page.waitForEvent("dialog");
    const answer = second.page.evaluate(() => window.confirm("Really?"));
    await pause(500);
    await (await asked).dismiss();
    assert.equal(await answer, false);

    const added = await second.context.newPage();
    await added.goto(addressOf("app.site.localhost"));
    assert.doesNotMatch(await added.content(), /taken/);
    assert.equal(await added.evaluate("typeof isTaken"), "undefined");
    await first.end();
    assert.equal(await hanging, "closed");
    assert.equal(second.context.pages().length, 2);
    assert.equal(await second.page.evaluate(() => 1), 1);
    await second.end();
    await untilEnded(profile);
  });

  test("after kill -9 the windows of a tool go away, and no other", async () => {
    const profile = await newProfile();
    const other = await open(profile);
    const countPages = async (): Promise<number> => (await listPages(other)).length;
    const tool = join(import.meta.dirname, "fixtures", "persistent-tool.ts");
    const killed = spawn(process.execPath, [tool, browser, profile.parent], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    await once(killed.stdout, "data");
    assert.equal(await countPages(), 3);
    killed.kill("SIGKILL");
    const deadline = Date.now() + patienceMs;
    while ((await countPages()) > 1 && Date.now() < deadline) {
      await pause(50);
    }
    assert.equal(await countPages(), 1);
    await other.end();
    await untilEnded(profile);
  });

  test("A tab that the person opened stayed, and kept the browser running.", async () => {
    const profile = await newProfile();
    const { context, page, end } = await open(profile);
    const session = await context.newCDPSession(page);
    const tab = context.waitForEvent("page", { timeout: patienceMs });
    await session.send("Target.createTarget", { url: addressOf("app.site.localhost") });
    await tab;
    await end();
    await untilEnded(profile);
  });

  test("A tab that came together with the window stayed, and kept the browser running.", async () => {
    const profile = await newProfile();
    const withTab: PersistentProfile = {
      ...profile,
      reachBrowser: (words, cleanUp) =>
        profile.reachBrowser([...words, addressOf("app.site.localhost")], cleanUp),
    };
    const { context, page, end } = await open(withTab);
    const isThere = (): boolean => context.pages().length === 2;
    await (isThere() || context.waitForEvent("page", { timeout: patienceMs }));
    assert.equal(context.pages()[0], page);
    await end();
    await untilEnded(profile);
  });

  test("The pages of a browser that the person closed came back, and kept the next one running.", async () => {
    const profile = await newProfile();
    const [first, second] = [await open(profile), await open(profile)];
    for (const { page } of [first, second]) {
      await signIn(page);
    }
    const whole = await first.context.browser()?.newBrowserCDPSession();
    await whole?.send("Browser.close").catch(() => undefined);
    await untilEnded(profile);
    if (!isLocal) {
      const lockAfterPowerCut = join(profile.folder, "lockfile");
      writeFileSync(lockAfterPowerCut, "");
    }

    const later = await open(profile);
    assert.deepEqual(await listPages(later), ["about:blank"]);
    assert.equal(await keptAt(later.page), all);
    await later.end();
    await untilEnded(profile);
  });

  test("tools that start at the same moment get one browser, also while it ends", async () => {
    const profile = await newProfile();
    for (let round = 0; round < starts; round += 1) {
      const windows = await Promise.all([open(profile), open(profile)]);
      await signIn(windows[0].page);
      assert.equal(await keptAt(windows[1].page), all, `Round ${round}`);
      await Promise.all(windows.map(({ end }) => end()));
    }
    await untilEnded(profile);
  });

  test("A window that the browser opened twice kept it running.", async () => {
    const profile = await newProfile();
    const twice: PersistentProfile = {
      ...profile,
      reachBrowser: (words, cleanUp) =>
        profile.reachBrowser([...words, String(words.at(-1))], cleanUp),
    };
    const { context, end } = await open(twice);
    assert.equal(context.pages().length, 1);
    await end();
    await untilEnded(profile);
  });

  test("A damaged file kept the browser from starting.", async () => {
    const profile = await newProfile();
    const first = await open(profile);
    await first.end();
    await untilEnded(profile);
    for (const file of [
      "Local State",
      "Toolbox/Preferences",
      "Toolbox/Secure Preferences",
      "Toolbox/Network/Cookies",
      "Toolbox/Cookies",
    ]) {
      if (existsSync(join(profile.folder, file))) {
        writeFileSync(join(profile.folder, file), "damaged");
        const later = await open(profile);
        await signIn(later.page);
        await later.end();
        await untilEnded(profile);
      }
    }
  });

  test("A browser signed its profile in to an account by itself, and synced it.", async () => {
    const profile = await newProfile();
    const { page, end } = await open(profile);
    await signIn(page);
    await page.goto("chrome://settings/people");
    await pause(accountWaitMs);
    const [status, accounts] = await page.evaluate(async () => {
      const script = "chrome://resources/js/cr.js";
      const { sendWithPromise } = await import(script);
      return [
        await sendWithPromise("SyncSetupGetSyncStatus"),
        await sendWithPromise("SyncSetupGetStoredAccounts"),
      ];
    });
    assert.equal(status.signedInUsername, "");
    assert.equal(status.syncSystemEnabled, false);
    assert.deepEqual(accounts, []);
    await end();
    await untilEnded(profile);
  });

  test("one site is cleared with the names below it, while a window is open", async () => {
    const profile = await newProfile();
    const { page, end } = await open(profile);
    const [host, below, other] = [
      "site.localhost",
      "app.site.localhost",
      "notsite.localhost",
    ] as const;
    for (const one of [host, below, other]) {
      await signIn(page, one);
    }
    await clearSite(profile, host);
    assert.deepEqual(
      [await keptAt(page, host), await keptAt(page, below), await keptAt(page, other)],
      [nothing, nothing, all],
    );
    await end();
    await untilEnded(profile);
  });

  test("What a site had stored inside another site was still there after clearing.", async () => {
    const profile = await newProfile();
    const { page, end } = await open(profile);
    const outer = "outer.localhost";
    const [cleared, other] = ["app.site.localhost", "notsite.localhost"] as const;
    for (const host of [cleared, other]) {
      await keepToken(await frameInside(page, outer, host));
    }
    await clearSite(profile, "site.localhost");
    assert.equal(await keptIn(await frameInside(page, outer, cleared)), nothing);
    assert.equal(await keptIn(await frameInside(page, outer, other)), ",1,1");
    await end();
    await untilEnded(profile);
  });

  test("everything is cleared, with a window open and without", async () => {
    const profile = await newProfile();
    const window = await open(profile);
    await signIn(window.page);
    await clearEverything(profile);
    assert.ok(!existsSync(profile.folder));
    await window.end();
    await clearEverything(profile);

    const later = await open(profile);
    assert.equal(await keptAt(later.page), nothing);
    await later.end();
    await untilEnded(profile);
    await clearEverything(profile);
    assert.ok(!existsSync(profile.folder));
  });

  test("A window that came too late stayed open.", { skip: !isLocal && "Linux only" }, async () => {
    const profile = await newProfile();
    await using cleanUp = new AsyncDisposableStack();
    await assert.rejects(openPersistentWindow(profile, cleanUp, 1), /did not answer within/);
    const deadline = Date.now() + patienceMs;
    while (!isRunning(profile) && Date.now() < deadline) {
      await pause(20);
    }
    assert.ok(isRunning(profile), "The browser never started");
    await untilEnded(profile);
  });

  test("a browser that cannot start says why", { skip: !isLocal && "Linux only" }, async () => {
    writeFileSync(join(scratch, "file"), "");
    const broken = await profileWithoutScreen(browser, join(scratch, "file"));
    await assert.rejects(open(broken), /ENOTDIR/);
  });

  test("A browser of Windows that could not start was started again and again.", {
    skip: isLocal && "Windows only",
  }, async () => {
    const noBrowser = { name: "no-browser", brand: "PowerShell", file: "powershell.exe" };
    const { parent } = await newProfile();
    const profile = windowsChromium(noBrowser).headed?.persistentProfile(parent, "ToolboxTest");
    assert.ok(profile);
    await assert.rejects(open(profile), /PowerShell ended with the code -?\d+ before/);
  });
});

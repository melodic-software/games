import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import * as windowsChrome from "@melodic-software/browser-launcher/browsers/windows-chrome.ts";
import * as windowsFirefox from "@melodic-software/browser-launcher/browsers/windows-firefox.ts";
import { findWindows } from "@melodic-software/browser-launcher/windows-host.ts";

import { run as recordVideo } from "../commands/record-video.ts";
import {
  address,
  newRepository,
  patiently,
  scratch,
  stepsFrom,
  toolbox,
  tryPage,
} from "./fixtures/try-page.ts";

/** Started by hand, because it opens browsers on Windows and takes the graphics card. */
const windows = findWindows();
const browser: BrowserAdapter = windowsChrome;
const askedEveryMilliseconds = 100;
const roundsToTry = 5;
const untilPageIsBusyMilliseconds = 2_000;
const untilLongCaptureRunsMilliseconds = 1_500;

/** Windows does not delete the folder of a running browser, so no folder also means no browser. */
const findLeftovers = (processId: number | undefined): string[] =>
  readdirSync(windows.temporaryFolder).filter((name) => name.startsWith(`capture-${processId}-`));

for (const one of [windowsChrome, windowsFirefox]) {
  test(`${one.name} draws with the graphics card, says which, and leaves nothing behind`, async () => {
    const { graphicsCard, warnings, errors } = await tryPage("playground.html", { browser: one });
    assert.ok(graphicsCard);
    assert.deepEqual([warnings, errors], [[], []]);
    assert.deepEqual(findLeftovers(process.pid), []);
  });
}

test("Chrome records a page that moves, smoothly and with its sound", async (t) => {
  const { video, missed, errors } = await recordVideo({
    url: `${address}/moving-tone.html`,
    file: join(scratch, "recorded", "page.mp4"),
    seconds: 10,
    size: "1920x1080",
    steps: stepsFrom({ click: "#play" }),
    minFps: 55,
    maxGap: 50,
    needSound: true,
    wait: 0,
    patience: 10,
    browser,
  });
  t.diagnostic(JSON.stringify(video));
  assert.deepEqual([missed, errors], [[], []]);
});

test("a page that locks the mouse does not confine the real one", async () => {
  const readLimits = () =>
    execFileSync(
      windows.powershell,
      [
        "-NoProfile",
        "-Command",
        "Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Cursor]::Clip.ToString()",
      ],
      { cwd: windows.home, encoding: "utf8" },
    );
  const before = readLimits();
  const locked = tryPage("pointer-lock.html", {
    browser,
    steps: stepsFrom({ click: "#lock" }, { waitFor: "#locked" }, { wait: 4_000 }),
  });
  let isDone = false;
  const finished = locked.finally(() => {
    isDone = true;
  });
  while (!isDone) {
    assert.equal(readLimits(), before);
    await pause(askedEveryMilliseconds);
  }
  assert.deepEqual((await finished).errors, []);
});

test("Chrome says how much memory its processes have for themselves", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const session = await (await windowsChrome.open(cleanUp)).newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const all = processInfo.map(({ id }) => id);
  assert.ok((await windowsChrome.readProcessMegabytes(all)) > 1);
});

test("a Chrome that closes at once is explained, and leaves nothing behind", async () => {
  const closing = {
    ...browser,
    open: (cleanUp: AsyncDisposableStack) => windowsChrome.open(cleanUp, "where.exe"),
  };
  await assert.rejects(tryPage("playground.html", { browser: closing }), {
    message: /^Chrome on Windows closed before it was ready\.$/,
    exitCode: 3,
  });
  assert.deepEqual(findLeftovers(process.pid), []);
});

test("a start that fails late leaves nothing behind", async () => {
  let whileRunning: string[] = [];
  const failing: BrowserAdapter = {
    ...browser,
    open: async (cleanUp) => {
      await browser.open(cleanUp);
      whileRunning = findLeftovers(process.pid);
      throw new Error("Failed after the browser was running");
    },
  };
  for (let round = 0; round < roundsToTry; round++) {
    await assert.rejects(tryPage("playground.html", { browser: failing }), {
      message: "Failed after the browser was running",
    });
    assert.equal(whileRunning.length, 1);
    assert.deepEqual(findLeftovers(process.pid), []);
  }
});

test("a capture that is killed outright while its page is busy takes its browser with it", async (t) => {
  const words = ["--url", `${address}/broken.html`, "--folder", scratch, "--wait", "60000"];
  const child = spawn(
    process.execPath,
    [toolbox, "--root", newRepository(), "capture", ...words, "--browser", windowsChrome.name],
    { stdio: "ignore" },
  );
  await t.waitFor(() => assert.equal(findLeftovers(child.pid).length, 1), patiently);
  await pause(untilPageIsBusyMilliseconds);
  child.kill("SIGKILL");
  await t.waitFor(() => assert.deepEqual(findLeftovers(child.pid), []), patiently);
});

test("a short capture starts and ends inside a long one", async () => {
  const folder = join(scratch, "long");
  const long = tryPage("playground.html", { browser, folder, wait: 6_000 });
  await pause(untilLongCaptureRunsMilliseconds);
  const short = await tryPage("playground.html", { browser, folder: join(scratch, "short") });
  assert.deepEqual([short.errors, (await long).errors], [[], []]);
  assert.ok(existsSync(join(folder, "640x480.png")));
});

test("a download arrives and leaves no folder on the drive", async () => {
  const strayFolder = `/mnt/c${windows.temporaryFolder}`;
  assert.equal(existsSync(strayFolder), false, `${strayFolder} was there before`);
  await using cleanUp = new AsyncDisposableStack();
  const chrome = await windowsChrome.open(cleanUp);
  const page = await chrome.newPage();
  await page.setContent('<a download="note.txt" href="data:text/plain,hello">Save</a>');
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("a")]);
  assert.equal(await download.failure(), null);
  assert.equal(existsSync(strayFolder), false);
});

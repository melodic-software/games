import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";

import {
  address,
  chromium,
  chromiumForAll,
  newRepository,
  patiently,
  scratch,
  stepsFrom,
  toolbox,
  tryPage,
  withChromium,
} from "./fixtures/try-page.ts";

/** Browsers of these tests put everything here, so what they leave behind can be told apart. */
const temporary = join(scratch, "temporary");
mkdirSync(temporary);
process.env["TMPDIR"] = temporary;

function findProcesses(...words: string[]): string[] {
  const { stdout } = spawnSync("pgrep", words, { encoding: "utf8" });
  return stdout.split("\n").filter(Boolean);
}

const browserGroups = new Set<string>();

function findLeftovers(): string[] {
  const browsers = findProcesses("-f", `user-data-dir=${temporary}`);
  for (const pid of browsers) {
    browserGroups.add(pid);
  }
  const helpers = [...browserGroups].flatMap((group) => findProcesses("-g", group));
  const folders = readdirSync(temporary).filter((name) => name.startsWith("playwright"));
  return [...folders, ...new Set([...browsers, ...helpers])];
}

test("a start that fails late leaves no browser and no folder behind", withChromium, async () => {
  let whileRunning: string[] = [];
  const failing: BrowserAdapter = {
    ...chromium,
    open: async (cleanUp) => {
      await chromium.open(cleanUp);
      whileRunning = findLeftovers();
      throw new Error("Failed after the browser was running");
    },
  };
  await assert.rejects(tryPage("playground.html", { browser: failing }), /Failed after/);
  assert.notDeepEqual(whileRunning, []);
  assert.deepEqual(findLeftovers(), []);
});

test("a capture that was stopped opens no more browsers", withChromium, async () => {
  const cleanUp = new AsyncDisposableStack();
  await cleanUp.disposeAsync();
  await assert.rejects(async () => chromium.open(cleanUp), ReferenceError);
  assert.deepEqual(findLeftovers(), []);
});

for (const [signal, exitCode] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const) {
  test(
    `a capture that gets ${signal} twice still takes its browser with it`,
    withChromium,
    async (t) => {
      const words = ["--root", newRepository(), "capture", "--url", `${address}/playground.html`];
      const child = spawn(
        process.execPath,
        [toolbox, ...words, "--folder", join(scratch, signal), "--wait", "60000"],
        { stdio: "ignore" },
      );
      const ended = once(child, "close");
      await t.waitFor(() => assert.ok(findLeftovers().length > 1), patiently);
      child.kill(signal);
      await pause(10);
      child.kill(signal);
      assert.deepEqual((await ended)[0], exitCode);
      assert.deepEqual(findLeftovers(), []);
    },
  );
}

test(
  "two captures that share a folder never pass one page off as the other",
  withChromium,
  async () => {
    const folder = join(scratch, "shared");
    const start = { folder, steps: stepsFrom({ picture: "start" }) };
    const first = Promise.withResolvers<void>();
    const late: BrowserAdapter = {
      ...chromium,
      open: async (cleanUp) => {
        await first.promise;
        return chromiumForAll.open(cleanUp);
      },
    };
    const long = tryPage("playground.html", { ...start, browser: late });
    const { errors, pictures } = await tryPage("slow-start.html", start);
    const picture = pictures[0]?.file ?? "";
    const ofFirst = readFileSync(picture);
    first.resolve();
    assert.deepEqual(errors, []);
    assert.match((await long).errors.join(), /Another capture saved .*start-640x480\.png during/);
    assert.deepEqual(readFileSync(picture), ofFirst);

    assert.deepEqual((await tryPage("playground.html", start)).errors, []);
    assert.notDeepEqual(readFileSync(picture), ofFirst);
  },
);

test("a full disk leaves the older picture whole", () => {
  const picture = join(scratch, "older.png");
  writeFileSync(picture, "older");
  const write = `
    const { writePicture } = await import("./write-screenshot.ts");
    writePicture(process.env.PICTURE, Buffer.alloc(5_000), Date.now() + 1_000);`;
  const inLittleSpace = `ulimit -f 1; exec "$0" --input-type=module -e "$1"`;
  const { stderr } = spawnSync("sh", ["-c", inLittleSpace, process.execPath, write], {
    cwd: import.meta.dirname,
    encoding: "utf8",
    env: { ...process.env, PICTURE: picture },
  });
  assert.match(stderr, /EFBIG/);
  assert.equal(readFileSync(picture, "utf8"), "older");
});

function failToCleanUp(cleanUp: AsyncDisposableStack): void {
  cleanUp.defer(() => {
    throw new Error("The folder is locked");
  });
  cleanUp.defer(() => {
    throw new Error("Chrome is still running");
  });
}

test("a clean-up that fails does not hide what failed first", async () => {
  const failing: BrowserAdapter = {
    ...chromium,
    open: async (cleanUp) => {
      failToCleanUp(cleanUp);
      throw new Error("The browser did not start");
    },
  };
  await assert.rejects(tryPage("playground.html", { browser: failing }), {
    message:
      /^The browser did not start\n.*failed\. Chrome is still running\n.*failed\. The folder is locked$/,
    exitCode: 1,
  });
});

test("a clean-up that fails does not hide a finished capture", withChromium, async () => {
  const locked: BrowserAdapter = {
    ...chromium,
    open: (cleanUp) => {
      failToCleanUp(cleanUp);
      return chromiumForAll.open(cleanUp);
    },
  };
  const { pictures, warnings } = await tryPage("playground.html", { browser: locked });
  assert.equal(pictures.length, 1);
  assert.match(warnings.join("\n"), /Chrome is still running\n.*The folder is locked/);
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import type { Browser, BrowserType } from "playwright-core";

import { launchSwept, makeSweptFolder } from "./temporary-folder.ts";

const POLL_MS = 50;
const PATIENCE_MS = 10_000;
const skip = process.platform === "win32" && "Sweeping needs sh and pgrep";

const scratch = mkdtempSync(join(tmpdir(), "sweep-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

async function until(holds: () => boolean): Promise<void> {
  const deadline = Date.now() + PATIENCE_MS;
  while (!holds()) {
    assert.ok(Date.now() < deadline, "It did not happen in time");
    await wait(POLL_MS);
  }
}

/** Stands in for a browser and notes the folder that it was started in. */
function fakeKind(start: (folder: string) => Promise<Browser>) {
  const seen = { folder: "" };
  const launch = () => {
    seen.folder = process.env["TMPDIR"] ?? "";
    return start(seen.folder);
  };
  return { seen, kind: { launch } as unknown as BrowserType };
}

test("the clean-up closes the browser and removes its folder", { skip }, async () => {
  let isClosed = false;
  const browser = {
    close: async () => {
      isClosed = true;
    },
  } as Browser;
  const { seen, kind } = fakeKind(async () => browser);
  {
    await using cleanUp = new AsyncDisposableStack();
    await launchSwept(kind, {}, cleanUp);
    assert.ok(existsSync(seen.folder));
  }
  assert.ok(isClosed);
  assert.ok(!existsSync(seen.folder));
});

test("a start that fails leaves no folder behind", { skip }, async () => {
  const { seen, kind } = fakeKind(async () => {
    throw new Error("No browser");
  });
  {
    await using cleanUp = new AsyncDisposableStack();
    await assert.rejects(launchSwept(kind, {}, cleanUp), /No browser/);
  }
  assert.ok(!existsSync(seen.folder));
});

test("a browser that is still starting is ended with its folder", { skip }, async () => {
  let ending: Promise<unknown[]> | undefined;
  const { seen, kind } = fakeKind(async (folder) => {
    const idle = "setInterval(() => {}, 1000)";
    const child = spawn(process.execPath, ["-e", idle, folder], {
      detached: true,
      stdio: "ignore",
    });
    ending = once(child, "exit");
    await ending;
    throw new Error("Ended while starting");
  });
  {
    await using cleanUp = new AsyncDisposableStack();
    launchSwept(kind, {}, cleanUp).catch(() => undefined);
    await until(() => ending !== undefined);
  }
  assert.equal((await ending)?.[1], "SIGKILL");
  assert.ok(!existsSync(seen.folder));
});

test("a folder is swept when its owner dies of an error", { skip }, async () => {
  const module = JSON.stringify(import.meta.resolve("./temporary-folder.ts"));
  const script = `import { makeSweptFolder } from ${module};
process.stdout.write(makeSweptFolder("orphan-").folder);
throw new Error("The owner failed");`;
  const owner = spawn(process.execPath, ["--input-type=module", "--eval", script], {
    env: { ...process.env, TMPDIR: scratch },
    stdio: ["ignore", "pipe", "ignore"],
  });
  let folder = "";
  owner.stdout.on("data", (text) => {
    folder += text;
  });
  const [status] = await once(owner, "close");
  assert.equal(status, 1);
  assert.ok(folder.startsWith(scratch));
  await until(() => !existsSync(folder));
});

test("removing a folder twice is harmless", { skip }, async () => {
  const { folder, remove } = makeSweptFolder("twice-");
  await remove();
  await remove();
  assert.ok(!existsSync(folder));
});

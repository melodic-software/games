import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as pause } from "node:timers/promises";

const isRunning = (processId: number): boolean => {
  try {
    return process.kill(processId, 0);
  } catch {
    return false;
  }
};

test("A browser that did not answer in time stayed, and showed its window later.", {
  skip: process.platform !== "linux" && "The stand-in needs Linux",
}, async () => {
  using cleanUp = new DisposableStack();
  const folder = mkdtempSync(join(tmpdir(), "silent-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  const silent = join(folder, "silent");
  const noted = join(folder, "noted");
  writeFileSync(silent, `#!/bin/sh\necho $$ > "${noted}"\nexec sleep 60\n`, { mode: 0o755 });
  const script = join(import.meta.dirname, "reach-browser.ts");
  const reaching = spawn(process.execPath, [script, silent, folder], { stdio: "pipe" });
  const ended = once(reaching, "close");
  reaching.stdin.write("{}\n");
  while (!existsSync(noted) || readFileSync(noted, "utf8") === "") {
    await pause(20);
  }
  const browser = Number(readFileSync(noted, "utf8"));
  assert.ok(isRunning(browser));
  reaching.stdin.end();
  assert.deepEqual(await ended, [0, null]);
  await pause(200);
  assert.ok(!isRunning(browser));
});

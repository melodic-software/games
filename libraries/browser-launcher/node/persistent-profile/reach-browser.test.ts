import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { persistentProfile } from "./local-chromium.ts";

const reachScript = fileURLToPath(import.meta.resolve("./reach-browser.ts"));
const askedOftenMs = 500;
const options = {
  timeout: 10_000,
  skip: process.platform === "win32" && "The stand-in for the browser is a shell script.",
};

function reachWith(t: TestContext, ending: string) {
  const scratch = mkdtempSync(join(tmpdir(), "reach-"));
  const folder = join(scratch, "profile");
  const program = join(scratch, "browser");
  const starts = join(scratch, "starts");
  mkdirSync(folder);
  writeFileSync(program, `#!/bin/sh\necho start >> ${starts}\n${ending}\n`, { mode: 0o755 });
  const begin = (): ChildProcess => {
    const reach = spawn(process.execPath, [reachScript, program, folder], { stdio: "ignore" });
    t.after(async () => {
      reach.kill();
      rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
    });
    return reach;
  };
  async function countStarts(atLeast: number): Promise<number> {
    const count = (): number =>
      existsSync(starts) ? readFileSync(starts, "utf8").trim().split("\n").length : 0;
    while (count() < atLeast) {
      await pause(20);
    }
    await pause(askedOftenMs);
    return count();
  }
  const lockBy = (processId = 0): void => {
    const nextLock = join(scratch, "next-lock");
    symlinkSync(`some-computer-${processId}`, nextLock);
    renameSync(nextLock, join(folder, "SingletonLock"));
  };
  function runOnFolder(): number | undefined {
    const waits = ["--eval", "setTimeout(() => {}, 10_000)", folder];
    const other = spawn(process.execPath, waits, { stdio: "ignore" });
    t.after(() => other.kill());
    return other.pid;
  }
  const lastPages = join(folder, "Toolbox", "Sessions");
  mkdirSync(lastPages, { recursive: true });
  return { begin, countStarts, folder, lastPages, lockBy, runOnFolder };
}

test("A window was handed over to a starting browser again and again.", options, async (t) => {
  const { begin, countStarts, lockBy } = reachWith(t, "exit 0");
  lockBy(process.pid);
  begin();
  assert.equal(await countStarts(1), 1);
  lockBy(process.ppid);
  assert.equal(await countStarts(2), 2);
});

test("The last pages came back, or a running browser lost its own.", options, async (t) => {
  const { begin, countStarts, lastPages, lockBy, runOnFolder } = reachWith(t, "exit 0");
  lockBy(runOnFolder());
  begin();
  await countStarts(1);
  assert.ok(existsSync(lastPages));
  const withTheNumberOfTheLastBrowser = process.pid;
  lockBy(withTheNumberOfTheLastBrowser);
  await countStarts(2);
  assert.ok(!existsSync(lastPages));
});

test("Each start held the log open until the tool ended.", {
  ...options,
  skip: process.platform !== "linux" && "Only Linux lists the open files of a process",
}, async (t) => {
  const { begin, countStarts, folder } = reachWith(t, "exit 0");
  const { pid } = begin();
  await countStarts(3);
  const open = spawnSync("ls", ["-l", `/proc/${pid}/fd`], { encoding: "utf8" }).stdout;
  assert.match(open, /socket|pipe/);
  const logOfTheLatestStart = 1;
  assert.ok(open.split(join(folder, "start.log")).length - 1 <= logOfTheLatestStart, open);
});

test("Other accounts could read a profile whose folder was there before.", options, async (t) => {
  const { begin, countStarts, folder } = reachWith(t, "exit 1");
  chmodSync(folder, 0o755);
  begin();
  await countStarts(1);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
});

test("Chromium on Windows opened a window that no tool could reach or close.", (t) => {
  t.mock.property(process, "platform", "win32");
  const { reachBrowser } = persistentProfile(join(tmpdir(), "never-made"));
  assert.throws(() => reachBrowser([], new AsyncDisposableStack()), /Choose windows-chrome/);
});

test("Two browsers that started at the same moment ended the tool.", options, async (t) => {
  const { begin } = reachWith(t, "exit 21");
  const [code] = await once(begin(), "close");
  assert.equal(code, 1);
});

for (const { title, isStillThere, program } of [
  {
    title: "A tool connected to the browser that was ending, not to the one with its window.",
    isStillThere: true,
    program: "exec sleep 2",
  },
  {
    title: "A tool connected to whatever listened on the port of the last browser.",
    isStillThere: false,
    program: 'ln -sfn "some-computer-$$" "$(echo "$1" | cut -d= -f2)/SingletonLock"; exec sleep 2',
  },
]) {
  test(title, options, async (t) => {
    const { folder, begin, countStarts, lockBy, runOnFolder } = reachWith(t, program);
    let connections = 0;
    const listener = createServer((socket) => {
      connections += 1;
      socket.destroy();
    });
    t.after(() => listener.close());
    await once(listener.listen(0, "127.0.0.1"), "listening");
    lockBy(isStillThere ? runOnFolder() : spawnSync("true").pid);
    const { port } = listener.address() as AddressInfo;
    writeFileSync(join(folder, "DevToolsActivePort"), `${port}\n/devtools/browser/old`);
    begin();
    await countStarts(1);
    assert.equal(connections, 0);
  });
}

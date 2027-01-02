import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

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
    rmSync(join(folder, "SingletonLock"), { force: true });
    symlinkSync(`some-computer-${processId}`, join(folder, "SingletonLock"));
  };
  const lastPages = join(folder, "Toolbox", "Sessions");
  mkdirSync(lastPages, { recursive: true });
  return { begin, countStarts, folder, lastPages, lockBy };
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
  const { begin, countStarts, lastPages, lockBy } = reachWith(t, "exit 0");
  lockBy(process.pid);
  begin();
  await countStarts(1);
  assert.ok(existsSync(lastPages));
  lockBy(spawnSync("true").pid);
  await countStarts(2);
  assert.ok(!existsSync(lastPages));
});

test("Two browsers that started at the same moment ended the tool.", options, async (t) => {
  const { begin } = reachWith(t, "exit 21");
  const [code] = await once(begin(), "close");
  assert.equal(code, 1);
});

test(
  "A tool connected to the browser that was ending, not to the one with its window.",
  options,
  async (t) => {
    const { folder, begin, countStarts, lockBy } = reachWith(t, "exec sleep 2");
    let connections = 0;
    const ending = createServer((socket) => {
      connections += 1;
      socket.destroy();
    });
    t.after(() => ending.close());
    await once(ending.listen(0, "127.0.0.1"), "listening");
    lockBy(process.pid);
    const { port } = ending.address() as AddressInfo;
    writeFileSync(join(folder, "DevToolsActivePort"), `${port}\n/devtools/browser/old`);
    begin();
    await countStarts(1);
    assert.equal(connections, 0);
  },
);

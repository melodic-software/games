import assert from "node:assert/strict";
import childProcess from "node:child_process";
import test from "node:test";

import { signalGroup } from "./index.ts";

test("a forced stop uses taskkill on Windows", { skip: process.platform !== "win32" }, (t) => {
  const kill = t.mock.method(process, "kill", () => true);
  const taskkill = t.mock.method(childProcess, "spawnSync", () => undefined);
  signalGroup(42, "SIGKILL");
  assert.deepEqual(taskkill.mock.calls[0]?.arguments, [
    "taskkill",
    ["/pid", "42", "/t", "/f"],
    { stdio: "ignore" },
  ]);
  assert.equal(kill.mock.callCount(), 0);
});

test("a forced stop reaches the whole group even if the leader already exited", {
  skip: process.platform === "win32",
}, (t) => {
  const kill = t.mock.method(process, "kill", () => {
    throw Object.assign(new Error("gone"), { code: "ESRCH" });
  });
  const taskkill = t.mock.method(childProcess, "spawnSync", () => undefined);
  signalGroup(42, "SIGKILL");
  assert.deepEqual(kill.mock.calls[0]?.arguments, [-42, "SIGKILL"]);
  signalGroup(42, "SIGWINCH");
  assert.deepEqual(kill.mock.calls[1]?.arguments, [-42, "SIGWINCH"]);
  assert.equal(taskkill.mock.callCount(), 0);
});

test("a missing or invalid group cannot signal unrelated processes", (t) => {
  const kill = t.mock.method(process, "kill", () => true);
  const taskkill = t.mock.method(childProcess, "spawnSync", () => undefined);
  for (const pid of [undefined, Number.NaN, -1, 0, 1]) {
    signalGroup(pid, "SIGKILL");
  }
  assert.equal(kill.mock.callCount(), 0);
  assert.equal(taskkill.mock.callCount(), 0);
});

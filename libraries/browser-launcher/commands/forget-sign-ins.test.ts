import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { environmentWithoutWindows, pretendToBeOn } from "../node/fixtures/other-computer.ts";
import { run } from "./forget-sign-ins.ts";

const state = mkdtempSync(join(tmpdir(), "forget-"));
after(() => rmSync(state, { recursive: true, force: true }));

test("everything is forgotten, and forgetting twice is harmless", () => {
  const folder = join(state, "toolbox", "browser-user-data", "local-chromium");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "Local State"), "my-secret");
  const script = `${pretendToBeOn("a Linux desktop")}
const { run } = await import(${JSON.stringify(import.meta.resolve("./forget-sign-ins.ts"))});
await run({ all: true });
await run({ site: "a.test", all: false });
console.log(JSON.stringify(await run({ all: true })));`;
  const { stdout, stderr } = spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", script],
    { env: { ...environmentWithoutWindows, XDG_STATE_HOME: state }, encoding: "utf8" },
  );
  assert.equal(JSON.parse(stdout || "{}").name, "sign-ins.forgotten", stderr);
  assert.ok(!existsSync(folder));
});

test("nothing is forgotten without a clear request", async () => {
  for (const given of [
    { all: false },
    { all: true, site: "a.test" },
    { all: false, site: "a b" },
  ]) {
    await assert.rejects(run(given), { exitCode: 2 });
  }
});

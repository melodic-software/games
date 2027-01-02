import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { openToolbox } from "@melodic-software/command-runtime";
import { withoutShellOnlyArguments } from "@melodic-software/command-runtime/mcp-server.ts";

import { environmentWithoutWindows, pretendToBeOn } from "../node/fixtures/other-computer.ts";
import { run } from "./clear-browsing-data.ts";

const state = mkdtempSync(join(tmpdir(), "clear-"));
after(() => rmSync(state, { recursive: true, force: true }));

function clearOn(computer: "a Linux desktop" | "WSL", script: string, env: object = {}) {
  const all = `${pretendToBeOn(computer)}
const { run } = await import(${JSON.stringify(import.meta.resolve("./clear-browsing-data.ts"))});
${script}`;
  return spawnSync(process.execPath, ["--input-type=module", "--eval", all], {
    env: { ...environmentWithoutWindows, XDG_STATE_HOME: state, ...env },
    encoding: "utf8",
  });
}

function keepSecret(): string {
  const folder = join(state, "toolbox", "browser-user-data", "local-chromium");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "Local State"), "my-secret");
  return folder;
}

test("everything is cleared, and clearing twice is harmless", () => {
  const folder = keepSecret();
  const { stdout, stderr } = clearOn(
    "a Linux desktop",
    `await run({ all: true });
await run({ site: "a.test", all: false });
console.log(JSON.stringify(await run({ all: true })));`,
  );
  assert.equal(JSON.parse(stdout || "{}").name, "browsing-data.cleared", stderr);
  assert.ok(!existsSync(folder));
});

test("The lock of a browser that crashed kept every sign-in there.", () => {
  const folder = keepSecret();
  const { pid } = spawnSync("true");
  symlinkSync(`some-computer-${pid}`, join(folder, "SingletonLock"));
  const { stdout, stderr } = clearOn(
    "a Linux desktop",
    "console.log((await run({ all: true })).name);",
    { PLAYWRIGHT_BROWSERS_PATH: join(state, "no-browsers") },
  );
  assert.equal(stdout.trim(), "browsing-data.cleared", stderr);
  assert.ok(!existsSync(folder));
});

test("a browser that cannot be cleared is named, and the others are cleared", () => {
  const folder = keepSecret();
  const { stdout, stderr } = clearOn(
    "WSL",
    `await run({ all: true }).catch(({ message }) => console.log(message));`,
  );
  assert.match(stdout, /^Chrome on Windows is not cleared\. .+/, stderr);
  assert.doesNotMatch(stdout, /Chromium on this computer/);
  assert.ok(!existsSync(folder));
});

test("An agent could clear every site whose name ends in com.", () => {
  const { stdout, stderr } = clearOn(
    "a Linux desktop",
    `for (const site of ["com", "*.com", "https://com/", "localhost", "[::1]", "127.0.0.1"]) {
  await run({ site, all: false }).then(() => console.log("cleared"), ({ exitCode }) => console.log(exitCode));
}`,
  );
  assert.deepEqual(
    stdout.trim().split("\n"),
    ["2", "2", "2", "cleared", "cleared", "cleared"],
    stderr,
  );
});

test("A site in another spelling matched nothing, and was told to be cleared.", () => {
  const { stdout, stderr } = clearOn(
    "a Linux desktop",
    `for (const site of [".a.test", "*.a.test", "a.test.", "https://a.test/x"]) {
  console.log((await run({ site, all: false })).text);
}`,
  );
  assert.equal(
    stdout.match(/ for a\.test or a name below it\. History .* stay/g)?.length,
    4,
    stderr,
  );
});

test("Clearing wrote every sign-in into the log of Playwright.", () => {
  const { stderr } = clearOn("a Linux desktop", "await run({ site: 'a.test', all: false });", {
    DEBUG: "pw:protocol",
  });
  assert.match(stderr, /Clear without DEBUG/);
});

test("An agent could delete the whole profile.", async () => {
  const root = join(import.meta.dirname, "..", "..", "..");
  const { tools } = await openToolbox(root, { only: "clear-browsing-data" });
  const tool = tools.get("clear-browsing-data");
  assert.ok(tool);
  const { site, all } = withoutShellOnlyArguments(tool).properties;
  assert.ok(site);
  assert.equal(all, undefined);
});

test("nothing is cleared without a clear request", async () => {
  for (const given of [
    { all: false },
    { all: true, site: "a.test" },
    { all: false, site: "a b" },
    { all: false, site: "file:///x" },
    { all: false, site: "a..test" },
    { all: false, site: "https://*.a.test" },
  ]) {
    await assert.rejects(run(given), { exitCode: 2 });
  }
});

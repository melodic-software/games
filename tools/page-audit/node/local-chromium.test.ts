import assert from "node:assert/strict";
import { type SpawnOptions, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { describe, test } from "node:test";

import { explainFailedStart } from "@melodic-software/browser-launcher/browsers/local-chromium.ts";

import { address, newRepository, scratch, toolbox, withChromium } from "./fixtures/try-page.ts";

test("a Chromium that cannot start is explained in one line", () => {
  const inSandbox =
    "browserType.launch: Target page, context or browser has been closed\n[pid=14][err] [14:14:1222/152508.614906:ERROR:third_party/crashpad/crashpad/util/linux/socket.cc:45] setsockopt: Operation not permitted (1)\nCall log:";
  assert.match(
    explainFailedStart(inSandbox).message,
    /^Chromium could not start here \(setsockopt: Operation not permitted \(1\)\), probably because of a sandbox\. .+$/,
  );
  const withoutLibrary =
    "[pid=23][err] chrome: error while loading shared libraries: libnspr4.so: cannot open shared object file: No such file or directory";
  assert.match(
    explainFailedStart(withoutLibrary).message,
    /^Chromium needs libnspr4\.so, .* install-deps chromium$/,
  );
});

const captureWords = (url: string): string[] => [
  toolbox,
  "--root",
  newRepository(),
  "capture",
  "--url",
  url,
  "--folder",
  scratch,
  "--patience",
  "1",
];

test("another version is found in a folder that is itself called like a version", () => {
  const newestChromium = import.meta.resolve(
    "@melodic-software/browser-launcher/newest-chromium.ts",
  );
  const find = `
    const { chromium } = await import("playwright-core");
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    const other = chromium.executablePath().replace(/chromium-\\d+(?!.*chromium-\\d)/, "chromium-7");
    mkdirSync(dirname(other), { recursive: true });
    writeFileSync(other, "");
    const { findNewestChromium } = await import(${JSON.stringify(newestChromium)});
    process.exitCode = findNewestChromium() === other ? 0 : 1;`;
  const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", find], {
    encoding: "utf8",
    cwd: import.meta.dirname,
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: join(scratch, "chromium-1") },
  });
  assert.equal(status, 0, stderr);
});

async function endWhileServing(
  program: string,
  words: readonly string[],
  env: SpawnOptions["env"],
) {
  const child = spawn(program, words, { env, stdio: ["ignore", "ignore", "pipe"] });
  const [stderr, [status]] = await Promise.all([text(child.stderr), once(child, "close")]);
  return { status, stderr };
}

const withoutNetwork = ["--dev-bind", "/", "/", "--unshare-net"];
const canMakeSandbox = spawnSync("bwrap", [...withoutNetwork, "true"]).status === 0;
const inSandbox = { skip: withChromium.skip || (!canMakeSandbox && "bwrap cannot start here") };

describe("a capture that cannot open the page", { concurrency: 2 }, () => {
  /** A process of its own, because Playwright reads the setting only once. */
  test("without a Chromium, the command that installs it is told", async () => {
    const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: scratch };
    const { status, stderr } = await endWhileServing(process.execPath, captureWords(address), env);
    assert.equal(status, 3);
    assert.match(
      stderr,
      /not installed here\. Run: cd ".+" && npx playwright-core install chromium/,
    );
  });

  test("a sandbox without a network is named as the reason", inSandbox, async () => {
    const words = [...withoutNetwork, process.execPath, ...captureWords("http://localhost:1")];
    const env = { ...process.env, XDG_CONFIG_HOME: join(scratch, "nobody") };
    const { status, stderr } = await endWhileServing("bwrap", words, env);
    assert.equal(status, 3);
    assert.match(stderr, /this shell has no network .*probably because of a sandbox/);
  });
});

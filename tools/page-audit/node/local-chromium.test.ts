import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";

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

/** A process of its own, because Playwright reads the setting only once. */
test("without a Chromium, the command that installs it is told", () => {
  const { status, stderr } = spawnSync(process.execPath, captureWords(address), {
    encoding: "utf8",
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: scratch },
  });
  assert.equal(status, 3);
  assert.match(stderr, /not installed here\. Run: cd ".+" && npx playwright-core install chromium/);
});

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

const withoutNetwork = ["--dev-bind", "/", "/", "--unshare-net"];
const canMakeSandbox = spawnSync("bwrap", [...withoutNetwork, "true"]).status === 0;
const inSandbox = { skip: withChromium.skip || (!canMakeSandbox && "bwrap cannot start here") };

test("a sandbox without a network is named as the reason", inSandbox, () => {
  const { status, stderr } = spawnSync(
    "bwrap",
    [...withoutNetwork, process.execPath, ...captureWords("http://localhost:1")],
    { encoding: "utf8", env: { ...process.env, XDG_CONFIG_HOME: join(scratch, "nobody") } },
  );
  assert.equal(status, 3);
  assert.match(stderr, /this shell has no network .*probably because of a sandbox/);
});

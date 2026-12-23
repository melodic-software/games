import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";

import { explainFailedStart } from "./browsers/local-chromium.ts";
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

/** A process of its own, because Playwright reads the setting only once. */
test("without a Chromium, the command that installs it is told", () => {
  const { status, stderr } = spawnSync(
    process.execPath,
    [
      toolbox,
      "--root",
      newRepository(),
      "capture",
      "--url",
      address,
      "--folder",
      scratch,
      "--patience",
      "1",
    ],
    { encoding: "utf8", env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: scratch } },
  );
  assert.equal(status, 3);
  assert.match(stderr, /not installed here\. Run: cd ".+" && npx playwright-core install chromium/);
});

const withoutNetwork = ["--dev-bind", "/", "/", "--unshare-net"];
const canMakeSandbox = spawnSync("bwrap", [...withoutNetwork, "true"]).status === 0;
const inSandbox = { skip: withChromium.skip || (!canMakeSandbox && "bwrap cannot start here") };

test("a sandbox without a network is named as the reason", inSandbox, () => {
  const words = ["--url", "http://localhost:1", "--folder", scratch, "--patience", "1"];
  const { status, stderr } = spawnSync(
    "bwrap",
    [...withoutNetwork, process.execPath, toolbox, "--root", newRepository(), "capture", ...words],
    { encoding: "utf8", env: { ...process.env, XDG_CONFIG_HOME: join(scratch, "nobody") } },
  );
  assert.equal(status, 3);
  assert.match(stderr, /this shell has no network .*probably because of a sandbox/);
});

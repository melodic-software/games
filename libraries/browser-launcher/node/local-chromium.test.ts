import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { environmentWithoutScreen } from "./without-screen.ts";

const starts = {
  "beside other options": `startLocalChromium({ args: ["--mute-audio"] }, cleanUp)`,
  "in a window": "startWindowForPerson(cleanUp)",
};
const places = ["chrome-linux64/chrome", "chrome-linux/chrome"];

for (const [how, start] of Object.entries(starts)) {
  test(`Chromium on this computer draws in software ${how}`, {
    skip: process.platform !== "linux" && "The stand-in for Chromium needs Linux",
  }, () => {
    using cleanUp = new DisposableStack();
    const folder = mkdtempSync(join(tmpdir(), "options-"));
    cleanUp.defer(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10 }));
    const options = join(folder, "options");
    for (const place of places) {
      const path = join(folder, "chromium-9999", place);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `#!/bin/sh\nprintf '%s\\n' "$@" > "${options}"\n`, { mode: 0o755 });
    }
    const script = `import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
os.release = () => "6.18.0-generic";
syncBuiltinESMExports();
import { findNewestChromium } from ${JSON.stringify(import.meta.resolve("./newest-chromium.ts"))};
import { startWindowForPerson } from ${JSON.stringify(import.meta.resolve("./window-for-person.ts"))};
import { startLocalChromium } from ${JSON.stringify(import.meta.resolve("./browsers/local-chromium.ts"))};
if (!findNewestChromium()?.startsWith(${JSON.stringify(folder)})) {
  throw new Error("This would start a real browser");
}
await using cleanUp = new AsyncDisposableStack();
await ${start}.catch(() => undefined);`;
    // https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-core/src/server/registry/index.ts#L397-L400
    const { stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
      env: { ...environmentWithoutScreen, DISPLAY: ":none", PLAYWRIGHT_BROWSERS_PATH: folder },
      encoding: "utf8",
    });
    assert.ok(existsSync(options), stderr);
    const given = readFileSync(options, "utf8").split("\n");
    for (const option of ["--disable-gpu", "--use-angle=swiftshader"]) {
      assert.ok(given.includes(option), given.join(" "));
    }
  });
}

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { environmentWithoutWindows, pretendToBeOn } from "./fixtures/other-computer.ts";

const starts = {
  "beside other options": `startLocalChromium({ args: ["--mute-audio"] }, cleanUp)`,
  "in a window": "startHeadedBrowser(cleanUp)",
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
    const script = `${pretendToBeOn("a Linux desktop")}
import { findNewestChromium } from ${JSON.stringify(import.meta.resolve("./newest-chromium.ts"))};
const { startHeadedBrowser } = await import(${JSON.stringify(import.meta.resolve("./headed-browser.ts"))});
import { startLocalChromium } from ${JSON.stringify(import.meta.resolve("./browsers/local-chromium.ts"))};
if (!findNewestChromium()?.startsWith(${JSON.stringify(folder)})) {
  throw new Error("This would start a real browser");
}
await using cleanUp = new AsyncDisposableStack();
await ${start}.catch(() => undefined);`;
    // https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-core/src/server/registry/index.ts#L397-L400
    const { stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
      env: {
        ...environmentWithoutWindows,
        PLAYWRIGHT_BROWSERS_PATH: folder,
        XDG_CONFIG_HOME: folder,
      },
      encoding: "utf8",
    });
    assert.ok(existsSync(options), stderr);
    const given = readFileSync(options, "utf8").split("\n");
    assert.ok(given.includes("--use-angle=swiftshader"), given.join(" "));
  });
}

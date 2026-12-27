import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import * as linuxWebkit from "@melodic-software/browser-launcher/browsers/linux-webkit.ts";
import { makeSweptFolder } from "@melodic-software/browser-launcher/temporary-folder.ts";
import { webkit } from "playwright-core";

import {
  address,
  newRepository,
  scratch,
  toolbox,
  tryPage,
  waitUntil,
  withChromium,
} from "./fixtures/try-page.ts";

const temporary = join(scratch, "swept");
mkdirSync(temporary);
process.env["TMPDIR"] = temporary;

test("a folder that is not needed any more goes at once", async () => {
  const { folder, remove } = makeSweptFolder("try-");
  writeFileSync(join(folder, "full"), "");
  await remove();
  assert.deepEqual(readdirSync(temporary), []);
});

test(
  "A capture that was killed outright left the folder of its browser.",
  withChromium,
  async () => {
    const words = ["--url", `${address}/playground.html`, "--folder", join(scratch, "killed")];
    const child = spawn(
      process.execPath,
      [toolbox, "--root", newRepository(), "capture", ...words, "--wait", "60000"],
      { stdio: "ignore" },
    );
    await waitUntil(() =>
      readdirSync(temporary).some((name) => readdirSync(join(temporary, name)).length > 0),
    );
    child.kill("SIGKILL");
    await waitUntil(() => readdirSync(temporary).length === 0);
    assert.deepEqual(readdirSync(temporary), []);
  },
);

const hasWebkit = existsSync(webkit.executablePath());
test("a page is taken with the engine of Safari", {
  skip: withChromium.skip || (!hasWebkit && "WebKit is not installed here"),
}, async () => {
  const { graphicsCard, errors } = await tryPage("playground.html", { browser: linuxWebkit });
  assert.deepEqual([graphicsCard, errors], [null, []]);
});

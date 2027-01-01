import assert from "node:assert/strict";
import { test } from "node:test";

import { browserNamed } from "@melodic-software/browser-launcher";

import { bundle } from "./bundle.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";

test(
  "a page takes the comments with its own function, also those that waited",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const [script, site, browser] = await Promise.all([
      bundle("../node/fixtures/page-that-sends.ts", { isModule: true }),
      servePages(cleanUp),
      (await browserNamed("local-chromium")).open(cleanUp),
    ]);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const came: { id: string; text: string; pictures: number[] }[] = [];
    await page.exposeFunction(
      "sendReport",
      (report: (typeof came)[number]) => void came.push(report),
    );
    async function open(isOffline: boolean) {
      await page.goto(`${site}/next`);
      await page.evaluate((is) => Object.assign(globalThis, { isOffline: is }), isOffline);
      await page.addScriptTag({ content: script, type: "module" });
      await page.waitForSelector("[data-screen-feedback]", { state: "attached" });
      return personAt(page);
    }

    const before = await open(true);
    await before.press("Unfold");
    await before.press("Whole page");
    await before.write("Wider");
    await before.press("Take a screenshot");
    await before.press("Visible page");
    await before.seesNoLonger("Saving file");
    await before.press("Send all");
    await before.sees("Not arrived yet");
    assert.equal(came.length, 0);

    const after = await open(false);
    await after.sees("Sent");
    await after.press("Settings");
    await after.sees("the makers of the sample");
    const [report, ...others] = came;
    assert.equal(others.length, 0);
    assert.equal(report?.text, "Wider");
    assert.equal(report.pictures.length, 1);
    assert.ok((report.pictures[0] ?? 0) > 1000);
  },
);

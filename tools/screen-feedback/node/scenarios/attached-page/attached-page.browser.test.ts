import assert from "node:assert/strict";
import { test } from "node:test";

import { browserNamed } from "@melodic-software/browser-launcher";

import { bundle } from "../../bundle.ts";
import { servePages } from "../../fixtures/pages.ts";
import { personAt } from "../../fixtures/person.ts";
import { inBrowser } from "../scenarios.ts";

const mostBytes = 1_000_000;

test(
  "a mark on a picture leaves a page attached to an issue as text that needs no explanation",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const [script, site, browser] = await Promise.all([
      bundle("../node/scenarios/attached-page/fixtures/page.ts", { isModule: true }),
      servePages(cleanUp),
      (await browserNamed("local-chromium")).open(cleanUp),
    ]);
    const code = script.replaceAll("</script", String.raw`<\/script`);
    const attached = `<!doctype html><meta charset="utf-8"><title>Pictures</title><body><script type="module">${code}</script>`;
    assert.ok(Buffer.byteLength(attached) < mostBytes, `${Buffer.byteLength(attached)} bytes`);

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.context().grantPermissions(["clipboard-read"]);
    await page.goto(`${site}/next`);
    await page.evaluate((html) => {
      const issue = document.createElement("iframe");
      issue.setAttribute("sandbox", "allow-scripts");
      issue.style.cssText = "position: fixed; inset: 0; width: 100vw; height: 100vh; border: 0";
      issue.srcdoc = html;
      document.body.replaceChildren(issue);
    }, attached);
    const frame = await (await page.waitForSelector("iframe")).contentFrame();
    assert.ok(frame);
    await frame.waitForSelector("[data-screen-feedback]", { state: "attached" });
    const person = await personAt(page, frame);
    await person.press("Expand");
    await person.press("Point");
    await frame.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
    await page.mouse.click(150, 450);
    await person.write("The crane is too small");
    await person.press("Add");
    await person.sees("Draft");
    await person.press("Settings");
    await person.press("Copy as text");
    await person.sees("Copied");
    const text = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(text, /Harbor at noon.*: The crane is too small/);
    assert.match(text, /a point in #harbor.*25 % from the left, 50 % from the top/);
  },
);

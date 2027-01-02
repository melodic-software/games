import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { browserNamed } from "@melodic-software/browser-launcher";
import type { Page } from "playwright-core";

import { bundle } from "./bundle.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";

const isAfter = process.env["LOOK_SIDE"] === "after";
const folder = join(process.env["LOOK_PICTURES"] ?? "pictures", isAfter ? "after" : "before");
mkdirSync(folder, { recursive: true });
const schemes = ["dark", "light"] as const;
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(folder, `${name}.png`) });
};

const river = `<!doctype html><title>Pictures</title><body style="margin: 0; font: 16px sans-serif">
<img id="river" alt="River at night" style="display: block"
  src='data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="%23234"/><path d="M0 220Q150 150 300 220T600 200V300H0z" fill="%23389"/></svg>'><p style="margin: 16px">Is the river right?</p>`;

for (const colorScheme of schemes) {
  test(`a page inside another site, ${colorScheme}`, { timeout: 90_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const [script, site, browser] = await Promise.all([
      bundle("../node/fixtures/page-without-camera.ts", { isModule: true }),
      servePages(cleanUp),
      (await browserNamed("local-chromium")).open(cleanUp),
    ]);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto(`${site}/next`);
    const code = script.replaceAll("</script", String.raw`<\/script`);
    await page.evaluate((html) => {
      const heading = Object.assign(document.createElement("h1"), { textContent: "Another site" });
      heading.style.cssText = "font: 600 24px sans-serif; margin: 12px 24px";
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.style.cssText =
        "position: fixed; inset: 56px 24px 24px; width: calc(100vw - 48px); height: calc(100vh - 80px); border: 1px solid #888; background: #fff";
      frame.srcdoc = html;
      document.body.replaceChildren(heading, frame);
    }, `${river}<script type="module">${code}</script>`);
    const frame = (await (await page.waitForSelector("iframe")).contentFrame()) ?? assert.fail();
    await frame.waitForSelector("#river");
    await page.waitForTimeout(3000);
    await shoot(page, `${colorScheme}-embedded`);
    if (!isAfter) {
      return;
    }
    const person = await personAt(page, frame);
    await person.press("Expand");
    await person.press("Point");
    await frame.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
    await page.mouse.click(174, 206);
    await person.write("This bank is too bright");
    await person.press("Add");
    await person.sees("Draft");
    await person.press("Settings");
    await page.context().grantPermissions(["clipboard-read"]);
    await person.press("Copy as text");
    await person.sees("Copied");
    writeFileSync(
      join(folder, `${colorScheme}-copied.txt`),
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    await person.press("Export");
    await person.sees("The page around this one may not allow it.");
    await shoot(page, `${colorScheme}-export`);
  });
}

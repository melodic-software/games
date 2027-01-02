import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import type { Page } from "@melodic-software/browser-fixtures";

import { inBrowser, openPage } from "../fixtures/open-example.ts";

async function openPaint(t: TestContext): Promise<Page> {
  const page = await openPage(t, { width: 1366, height: 768 });
  await page.keyboard.press("v");
  await page.getByRole("radio", { name: "Paint" }).click();
  await page.locator(".swatch").first().waitFor();
  return page;
}

test("A double click on a color put two mixers under it.", inBrowser, async (t) => {
  const page = await openPaint(t);
  const { promise: isLetGo, resolve: letGo } = Promise.withResolvers<void>();
  await page.route("**/color-picker.ts", async (route) => {
    await isLetGo;
    await route.continue();
  });
  const swatch = page.locator(".swatch").first();
  const mixer = page.locator(".mixer");
  await swatch.dblclick();
  assert.equal(await swatch.getAttribute("aria-expanded"), "false", "opened, and closed again");
  await swatch.click();
  letGo();
  await mixer.waitFor();
  assert.equal(await mixer.count(), 1);
  const light = page.getByRole("slider", { name: "Sail: Lightness" });
  await light.focus();
  await page.keyboard.press("End");
  await page.getByRole("button", { name: "Sail: #ffffff" }).waitFor();
  await swatch.dblclick();
  assert.ok(await mixer.isVisible(), "the same as with calm clicks");
  await page.keyboard.press("Escape");
  assert.ok(await mixer.isHidden());
});

test("The colors to choose from were all alike in forced colors.", inBrowser, async (t) => {
  const page = await openPaint(t);
  await page.emulateMedia({ forcedColors: "active" });
  await page.locator(".swatch").first().click();
  const colors = page.locator(".mixer-color");
  await colors.first().waitFor();
  const seen = await colors.evaluateAll((all) =>
    all.map((one) => [one.getAttribute("title"), getComputedStyle(one).backgroundColor]),
  );
  const shown = new Set(seen.map(([, color]) => color));
  assert.equal(shown.size, new Set(seen.map(([title]) => title)).size);
  assert.ok(shown.size > 1);
});

test("Nobody was told that the mixer did not load.", inBrowser, async (t) => {
  const page = await openPaint(t);
  await page.route("**/color-picker.ts", (route) => route.abort());
  const swatch = page.locator(".swatch").first();
  await swatch.click();
  await page.getByRole("alert").getByText("does not answer").waitFor();
  assert.equal(await swatch.getAttribute("aria-expanded"), "false");
  await page.unroute("**/color-picker.ts");
  await swatch.click();
  await page.locator(".mixer").waitFor();
});

test("Enter in a written color also opened the mixer, and Esc took it.", inBrowser, async (t) => {
  const page = await openPaint(t);
  const swatch = page.locator(".swatch").first();
  const written = page.getByLabel("Sail as a written color");
  await swatch.focus();
  await page.keyboard.press("#");
  await page.keyboard.type("0AF");
  await page.keyboard.press("Enter");
  assert.equal(await written.inputValue(), "#00aaff");
  assert.ok(await swatch.evaluate((one) => one.matches(":focus")));
  assert.equal(await swatch.getAttribute("aria-expanded"), "false");
  await page.keyboard.press("#");
  await page.keyboard.type("#00ff00");
  await page.keyboard.press("Escape");
  assert.equal(await written.inputValue(), "#00aaff");
  await page.getByRole("button", { name: "Sail: #00aaff" }).waitFor();
});

test("After a word that is no color, nobody was told why.", inBrowser, async (t) => {
  const page = await openPaint(t);
  await page.clock.install();
  const written = page.getByLabel("Sail as a written color");
  await written.fill("sky");
  await page.keyboard.press("Enter");
  const told = page.getByRole("alert").getByText("This is no color. Write it like #e0452a.");
  await told.waitFor();
  assert.equal(await written.getAttribute("aria-invalid"), "true");
  assert.equal(await written.inputValue(), "#e0452a");
  await page.clock.fastForward(4000);
  await told.waitFor({ state: "hidden" });
  assert.equal(await written.getAttribute("aria-invalid"), null);
});

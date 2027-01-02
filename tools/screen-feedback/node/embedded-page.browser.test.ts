import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { browserNamed } from "@melodic-software/browser-launcher";

import { bundle } from "./bundle.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";

const building = bundle("../node/fixtures/page-without-camera.ts", { isModule: true });
const longerThanTheSearchForATool = 2000;
const river = `<!doctype html><title>Pictures</title><body style="margin: 0">
<img id="river" alt="River at night" style="display: block"
  src='data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"></svg>'>`;

async function openSite(cleanUp: AsyncDisposableStack) {
  const [script, site, browser] = await Promise.all([
    building,
    servePages(cleanUp),
    (await browserNamed("local-chromium")).open(cleanUp),
  ]);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${site}/next`);
  async function embed(sandbox: string) {
    const code = script.replaceAll("</script", String.raw`<\/script`);
    await page.evaluate(
      ([html, allowed]) => {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", allowed);
        frame.style.cssText = "position: fixed; inset: 0; width: 100vw; height: 100vh; border: 0";
        frame.srcdoc = html;
        document.body.replaceChildren(frame);
      },
      [`${river}<script type="module">${code}</script>`, sandbox] as const,
    );
    const frame = await (await page.waitForSelector("iframe")).contentFrame();
    return frame ?? assert.fail("The page has no frame.");
  }
  return { page, script, embed };
}

async function commentInside(cleanUp: AsyncDisposableStack, sandbox: string) {
  const { page, embed } = await openSite(cleanUp);
  const frame = await embed(sandbox);
  await frame.waitForSelector("[data-screen-feedback]", { state: "attached" });
  const person = await personAt(page, frame);
  await person.press("Expand");
  await person.press("Point");
  await frame.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
  await page.mouse.click(150, 150);
  await person.write("This bank is too bright");
  await person.press("Add");
  await person.sees("Draft");
  await person.press("Settings");
  return { page, person };
}

suite("a page shown inside another site", () => {
  test("it has the panel, and its comments can be copied", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await commentInside(cleanUp, "allow-scripts");
    await page.context().grantPermissions(["clipboard-read"]);
    await person.press("Copy as text");
    await person.sees("Copied");
    const text = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(text, /^1\. .*River at night.*: This bank is too bright \(Draft\)$/m);
    assert.match(text, /^ {3}Place: a point in #river.*; 25 % from the left, 50 % from the top$/m);
  });

  test("it says that a file may not arrive", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await commentInside(cleanUp, "allow-scripts");
    let files = 0;
    page.on("download", () => {
      files += 1;
    });
    await person.press("Export");
    await person.sees("The page around this one may not allow it. Use Copy as text.");
    assert.equal(files, 0);
  });

  test("it has no second tool in a page that has the tool", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, script, embed } = await openSite(cleanUp);
    await page.addScriptTag({ content: script, type: "module" });
    await page.waitForSelector("[data-screen-feedback]", { state: "attached" });
    const frame = await embed("allow-scripts");
    await frame.waitForSelector("#river");
    await setTimeout(longerThanTheSearchForATool);
    assert.equal(await frame.locator("[data-screen-feedback]").count(), 0);
  });
});

suite("a page that leaves out the camera", () => {
  test("its file is smaller by the camera", inBrowser, async () => {
    const [without, whole, camera] = await Promise.all([
      building,
      bundle("../node/fixtures/page-that-sends.ts", { isModule: true }),
      bundle("picture/page-picture.ts", { isModule: true }),
    ]);
    assert.ok(whole.length - without.length > 0.9 * camera.length);
  });

  test("it offers pictures only when the page takes them", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, script } = await openSite(cleanUp);
    await page.addScriptTag({ content: script, type: "module" });
    await page.waitForSelector("[data-screen-feedback]", { state: "attached" });
    const person = await personAt(page);
    await person.press("Expand");
    await person.press("Whole page");
    await person.seesKey("Add files");
    await person.seesNoKey("Take a screenshot");
    await person.press("Discard");
    await page.evaluate(() =>
      Object.assign(globalThis, {
        screenFeedback: {
          screenshot: () => new OffscreenCanvas(40, 30).convertToBlob({ type: "image/png" }),
        },
      }),
    );
    await person.press("Whole page");
    await person.seesKey("Take a screenshot");
  });
});

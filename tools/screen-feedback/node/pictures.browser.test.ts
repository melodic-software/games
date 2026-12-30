import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};

const showMessage = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const message = document.createElement("div");
    message.id = "message";
    message.style.cssText =
      "position: fixed; left: 40px; top: 40px; width: 90px; height: 30px; background: #ff00aa";
    document.body.append(message);
  });

test("each mark brings the page as it was then, without the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, browser, site } = await openLoop(cleanUp);
  const page = await open("/game");
  const withoutTool = await browser.newPage();
  await withoutTool.goto(`${site}/game`);
  await Promise.all([page, withoutTool].map(showMessage));
  const before = await seePicture(browser, await withoutTool.screenshot());
  const person = await personAt(page);
  await person.press("Point");
  await person.mark(400, 300);
  const files = join((await run(["comments"])).answer.store, "files");
  await valueAtLast(async () => existsSync(files) && readdirSync(files).length, 2);
  await page.evaluate(() => document.querySelector("#message")?.remove());
  await person.write("What does it say?");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  const [picture, ...others] = (await run(["comments", "c1"])).answer.comment.pictures;
  assert.equal(others.length, 0);
  assert.deepEqual(picture.window, { width: 1280, height: 720, pixelRatio: 1 });
  const unmarked = await seePicture(browser, picture.unmarked);
  assert.ok(unmarked.pixels.equals(before.pixels), "it is what was seen before the tool came");
  const marked = await seePicture(browser, picture.marked);
  const changed = marked.pixels.filter((one, at) => one !== before.pixels[at]).length;
  assert.ok(changed > 0 && changed < 4000, `only the mark is new: ${changed}`);
});

test("nothing of a picture stays on the page or in a frame", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, browser, site } = await openLoop(cleanUp);
  const page = await open("/prototype");
  const signs = async (): Promise<number> => {
    // Why: only time tells that something does not come any more.
    await page.waitForTimeout(100);
    return (await seePicture(browser, await page.screenshot())).count("#7f837e");
  };
  const person = await personAt(page);
  const takePage = async (words: string): Promise<void> => {
    await person.press("Say what you want");
    await person.write(words);
    // Why: the panel grows when the words are kept, and the keys move with it.
    await person.sees(words);
    await person.press("Add a picture of the page");
    await person.press("The page");
    await person.sees("page.png");
    await page.keyboard.press("Enter");
    await person.sees(words);
  };
  const thing = await page.frameLocator("iframe").locator("#save").boundingBox();
  await person.press("Point");
  await person.mark((thing?.x ?? 0) + 5, (thing?.y ?? 0) + 5);
  await person.write("In here");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Add");
  await takePage("All of it");
  assert.equal(await signs(), 0, "in the frame");

  // Why: a small window gives its picture before the tool is back.
  await page.goto(`${site}/next`);
  await page.setViewportSize({ width: 320, height: 240 });
  for (const words of ["One", "Two", "Three"]) {
    await takePage(words);
  }
  assert.equal(await signs(), 0, "on the page");
});

test(
  "no picture shows what is typed in secret, or what a page calls private",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, run, browser } = await openLoop(cleanUp);
    const page = await open("/prototype");
    const person = await personAt(page);
    for (const frame of page.frames()) {
      await frame.evaluate(() => {
        const secrets = [
          '<input type="password" value="secret">',
          '<input autocomplete="section-a cc-number" value="4111">',
          '<input autocomplete="one-time-code" value="123456">',
          "<p data-private>Ann<b style='position: relative; top: 60px'>Her street</b></p>",
        ].map((one) => one.replace(/^<\w+/, "$& class=secret"));
        const style =
          "<style>.secret, .secret * { background: #f00; color: #f00; border: 0; outline: 0 } .open { background: #00f }</style>";
        const closed = document.createElement("div");
        closed.attachShadow({ mode: "open" }).innerHTML = `${style}${secrets[0]}`;
        document.body.insertAdjacentHTML(
          "afterbegin",
          `${style}<p class=open>All may read this</p>${secrets.join("")}`,
        );
        document.body.append(closed);
        document.documentElement.style.zoom = "1.5";
      });
    }
    await person.press("Point");
    await person.mark(60, 60);
    await person.write("Look");
    await person.press("Send now");
    await person.sees("Sent");
    const [{ marked, unmarked }] = (await run(["comments", "c1"])).answer.comment.pictures;
    for (const path of [marked, unmarked]) {
      const picture = await seePicture(browser, path);
      assert.equal(picture.count("#ff0000"), 0);
      assert.ok(picture.count("#0000ff") > 0, "the rest can be seen");
    }
  },
);

test("a person adds a picture of a mark, of an area and of the page", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, browser } = await openLoop(cleanUp);
  const page = await open("/game");
  const person = await personAt(page);
  const drag = async (from: [number, number], to: [number, number]): Promise<void> => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to);
    await page.mouse.up();
  };
  const take = async (what: string): Promise<void> => {
    await person.press("Add a picture of the page");
    await person.press(what);
  };
  await take("An area");
  await person.mayMark();
  await drag([100, 100], [200, 150]);
  await person.sees("area.png");
  await person.isOff("Point");
  // Why: the panel grows until the picture is kept, and its keys move with it.
  await person.sees("Send all");
  await person.press("Point");
  await person.mayMark();
  await drag([300, 200], [500, 300]);
  await person.sees("Add");
  await person.look((root) =>
    root.querySelector<HTMLElement>(".desk .icon-down")?.closest("button")?.click(),
  );
  await take("This mark");
  await person.sees("mark.png");
  await take("An area");
  await drag([100, 100], [350, 260]);
  await person.sees("area.png");
  await person.press("Add a picture of the page");
  await person.press("With marks");
  await person.press("The page");
  await person.sees("page.png");
  await person.press("Send now");
  await person.seesNoLonger("Add");
  const ink = await person.look((root) =>
    getComputedStyle(root.host).getPropertyValue("--ink").trim(),
  );
  const { files, pictures } = (await run(["comments", "c1"])).answer.comment;
  assert.equal(pictures.length, 1, "an area is no mark");
  const seen = await Promise.all(
    files.map(async ({ name, path }: { name: string; path: string }) => {
      const picture = await seePicture(browser, path);
      return [name, picture.width, picture.height, picture.count(ink) > 0];
    }),
  );
  assert.deepEqual(seen, [
    ["area.png", 100, 50, false],
    ["mark.png", 248, 148, true],
    ["area.png", 250, 160, true],
    ["page.png", 1280, 720, false],
  ]);
});

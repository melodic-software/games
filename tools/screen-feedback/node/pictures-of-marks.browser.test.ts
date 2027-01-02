import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import type { CDPSession } from "playwright-core";

import type { Box } from "../core/shapes.ts";
import { type PictureSeen, seePicture } from "./fixtures/picture.ts";
import { cards, inBrowser, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const rectangle = { x: 300, y: 450, width: 100, height: 60 };
const ellipse = { x: 500, y: 420, width: 200, height: 120 };
const drag = ({ x, y, width, height }: Box) => [
  { x, y },
  { x: x + width, y: y + height },
];
const cornersWithoutNumber = [
  { x: ellipse.x + ellipse.width, y: ellipse.y },
  { x: ellipse.x + ellipse.width, y: ellipse.y + ellipse.height },
  { x: ellipse.x, y: ellipse.y + ellipse.height },
];
const blank = { x: 450, y: 600 };

function isDrawnIn({ pixels, width }: PictureSeen, box: Box): boolean {
  const colorAt = (x: number, y: number): number => pixels.readUInt32BE((y * width + x) * 4);
  return Array.from({ length: box.width * box.height }).some(
    (_, at) =>
      colorAt(box.x + (at % box.width), box.y + Math.floor(at / box.width)) !==
      colorAt(blank.x, blank.y),
  );
}
const shownIn = (picture: PictureSeen) => ({
  rectangle: isDrawnIn(picture, { ...rectangle, y: rectangle.y + 50, height: 20 }),
  ellipse: isDrawnIn(picture, { ...ellipse, x: 560, width: 80, y: 530, height: 20 }),
  handles: cornersWithoutNumber.some(({ x, y }) =>
    isDrawnIn(picture, { x: x - 6, y: y - 6, width: 12, height: 12 }),
  ),
});

test("a picture shows the marks that the person sees, and no handle", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await stageWith(cleanUp, cards);
  const browser = page.context().browser();
  assert.ok(browser);
  await useTool(page, person, "Point");
  await byMouse(page, drag(rectangle), nowhere);
  await person.sees("Add");
  await person.write("One");
  await person.press("Add");
  await person.seesNoLonger("Send now");
  await person.press("1");
  await person.press("Hide this mark");
  await page.keyboard.press("Escape");
  await useTool(page, person, "Ellipse");
  await byMouse(page, drag(ellipse), nowhere);
  await person.sees("An ellipse on");
  await person.write("Two");
  const onlyOwn = { rectangle: false, ellipse: true, handles: true };
  const seen = async () => shownIn(await seePicture(browser, await page.screenshot()));
  assert.deepEqual(await valueAtLast(seen, onlyOwn), onlyOwn);

  await person.look((root) =>
    root.querySelector<HTMLElement>(".editor .icon-camera")?.closest("button")?.click(),
  );
  await person.press("Visible page");
  await person.sees("page.png");
  await person.press("Add");
  await person.seesNoLonger("Send now");
  await person.press("Show marks");
  await person.press("Whole page");
  await person.press("Take a screenshot");
  await person.press("Visible page");
  await person.sees("The whole page");
  const seenNow = (): Promise<unknown> =>
    person.look((root) => ({
      rows: [...root.querySelectorAll(".thread")].map((one) => one.textContent),
      told: [...root.querySelectorAll(".told")].map((one) => one.textContent).filter(Boolean),
      editor: root.querySelector<HTMLElement>(".editor")?.hidden,
    }));
  const atSend: unknown[] = [await seenNow()];
  await person.press("Send all");
  atSend.push(await seenNow());
  await person.seesAllSent();
  atSend.push(await seenNow());

  const [, two, whole] = await Promise.all(
    ["c1", "c2", "c3"].map(async (comment) => (await ask({ word: "comments", comment })).comment),
  ).catch(async (error: unknown) => {
    const first = [await seenNow(), await ask({ word: "comments" })];
    await new Promise((later) => setTimeout(later, 3000));
    const later = [await seenNow(), await ask({ word: "comments" })];
    throw new Error(`SEEN ${String(error)} ${JSON.stringify({ atSend, first, later })}`);
  });
  const see = async (path: string) => shownIn(await seePicture(browser, path));
  const none = { rectangle: false, ellipse: false, handles: false };
  assert.deepEqual(await see(two.screenshots[0].unmarked), none);
  assert.deepEqual(await see(two.screenshots[0].marked), { ...none, ellipse: true });
  assert.deepEqual(await see(two.files[0].path), { ...none, ellipse: true });
  assert.deepEqual(await see(whole.files[0].path), none);
});

test("a mark that is undone takes its waiting screenshot with it", inBrowser, async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await stageWith(cleanUp, cards);
  const captured = Promise.withResolvers<void>();
  const driver = Object.getPrototypeOf(await page.context().newCDPSession(page));
  const { send } = driver;
  t.mock.method(driver, "send", async function (this: CDPSession, name: string, given?: object) {
    if (name === "Page.captureScreenshot") {
      await captured.promise;
    }
    return send.call(this, name, given);
  });
  await useTool(page, person, "Ellipse");
  await byMouse(page, drag(ellipse), nowhere);
  await person.sees("An ellipse on");
  await person.press("Undo");
  await person.seesNoLonger("An ellipse on");
  captured.resolve();
  await useTool(page, person, "Ellipse");
  await byMouse(page, drag(rectangle), nowhere);
  await person.sees("An ellipse on");
  await person.write("Only this");
  await person.press("Send now");
  await person.sees("Sent");
  const { comments } = await ask({ word: "comments" });
  assert.equal(comments.length, 1);
  const { screenshots } = (await ask({ word: "comments", comment: comments[0].comment })).comment;
  assert.equal(screenshots.length, 1);
  const allFiles = dirname(dirname(screenshots[0].marked));
  assert.equal(readdirSync(allFiles).length, 2, "nothing is stored of the mark that is gone");
});

import assert from "node:assert/strict";
import test from "node:test";

import type { Page } from "@melodic-software/browser-fixtures";

import { inBrowser, openExample } from "#open-example.ts";

const anchor = { x: 300, y: 200 };
async function openStage(t: Parameters<typeof openExample>[0]) {
  const page = await openExample(t);
  await page.clock.install();
  await page.evaluate(async ({ x, y }) => {
    const { openNotices, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const undone: string[] = [];
    const notices = openNotices({ root: screen.root, signal: new AbortController().signal });
    screen.add(notices.node);
    const place = { getBoundingClientRect: () => new DOMRect(x, y) };
    const undo = {
      words: "Undo",
      help: "Brings it back",
      isOffered: () => true,
      act: () => void undone.push("Undo"),
    };
    Object.assign(globalThis, {
      undone,
      tell: {
        Copied: () => notices.tell("Copied", place),
        Deleted: () => notices.tell("Deleted", place, undo),
      },
    });
  }, anchor);
  const status = page.locator('[data-screen="test"]').getByRole("status");
  return {
    page,
    status,
    undo: status.getByRole("button", { name: "Undo" }),
    words: () => status.textContent(),
    tell: (words: "Copied" | "Deleted") =>
      page.evaluate((name) => Reflect.get(globalThis, "tell")[name](), words),
  };
}
const boxOf = async (page: Page) =>
  (await page.locator('[data-screen="test"] .notice').boundingBox()) ?? assert.fail("No notice");

test(
  "A notice goes after five seconds, also when the pointer rests where it opens.",
  inBrowser,
  async (t) => {
    const { page, words, tell } = await openStage(t);
    for (const said of ["Copied", "Deleted"] as const) {
      await page.mouse.move(anchor.x + 20, anchor.y + 20);
      await tell(said);
      const { x, y, width, height } = await boxOf(page);
      const isBeside =
        x > anchor.x + 20 ||
        x + width < anchor.x + 20 ||
        y > anchor.y + 20 ||
        y + height < anchor.y + 20;
      assert.ok(isBeside, `${said} opens under the pointer`);
      await page.clock.fastForward(4900);
      assert.match((await words()) ?? "", new RegExp(said));
      await page.clock.fastForward(200);
      assert.equal(await words(), "");
    }
  },
);

test(
  "A pointer that moves onto a notice holds it, and so does the keyboard.",
  inBrowser,
  async (t) => {
    const { page, undo, words, tell } = await openStage(t);
    await tell("Deleted");
    await undo.hover();
    await page.clock.fastForward(20_000);
    assert.equal(await words(), "DeletedUndo");
    await page.mouse.move(900, 700);
    await page.clock.fastForward(4900);
    assert.equal(await words(), "DeletedUndo", "its time starts anew");
    await undo.focus();
    await page.clock.fastForward(20_000);
    assert.equal(await words(), "DeletedUndo");
    await undo.blur();
    await page.clock.fastForward(5100);
    assert.equal(await words(), "");
  },
);

test("A press beside a notice closes it, and so does Escape.", inBrowser, async (t) => {
  const { page, undo, status, words, tell } = await openStage(t);
  await tell("Deleted");
  await status.getByText("Deleted").click();
  assert.equal(await words(), "DeletedUndo", "a press on it is no press beside it");
  await page.mouse.click(900, 700);
  assert.equal(await words(), "");
  await tell("Deleted");
  await page.keyboard.press("Escape");
  assert.equal(await words(), "");
  await tell("Deleted");
  await undo.click();
  assert.equal(await words(), "");
  assert.deepEqual(await page.evaluate(() => Reflect.get(globalThis, "undone")), ["Undo"]);
});

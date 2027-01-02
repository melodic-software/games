import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

test("A notice goes away by itself, but not from under the pointer.", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.clock.install();
  await page.evaluate(async () => {
    const { openNotices, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const notices = openNotices();
    screen.add(notices.node);
    const anchor = { getBoundingClientRect: () => new DOMRect(300, 200) };
    const action = { words: "Undo", help: "Brings it back", isOffered: () => true };
    const tell = {
      Copied: () => notices.tell("Copied", anchor),
      Deleted: () => notices.tell("Deleted", anchor, { ...action, act: () => undefined }),
    };
    Object.assign(globalThis, { tell });
  });
  const tell = (words: "Copied" | "Deleted"): Promise<void> =>
    page.evaluate((name) => Reflect.get(globalThis, "tell")[name](), words);
  const status = page.locator('[data-screen="test"]').getByRole("status");
  const words = (): Promise<string | null> => status.textContent();

  await tell("Copied");
  assert.equal(await words(), "Copied");
  await page.clock.fastForward(5000);
  assert.equal(await words(), "");

  await tell("Deleted");
  await page.clock.fastForward(5000);
  assert.equal(await words(), "DeletedUndo");
  await status.getByRole("button", { name: "Undo" }).hover();
  await page.clock.fastForward(20_000);
  assert.equal(await words(), "DeletedUndo");
  await page.mouse.move(900, 700);
  await page.clock.fastForward(11_000);
  assert.equal(await words(), "");
});

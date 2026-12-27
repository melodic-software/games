import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { onScreen } from "@melodic-software/screen-parts/on-screen.ts";
import type { Page } from "playwright-core";

const { inBrowser, openPage } = await onScreen(import.meta.dirname);

const openBox = (t: TestContext): Promise<Page> =>
  openPage(t, { width: 500, height: 400, page: "example/broken-line.html" });
const fieldOf = (page: Page) => page.getByRole("textbox", { name: "Your idea" });
const keyOf = (page: Page) => page.getByRole("button", { name: "Send" });
const picturesOf = (page: Page) => page.getByRole("button", { name: "Leave this picture out" });

const give = (page: Page, how: "drop" | "paste", kind = "image/png"): Promise<void> =>
  fieldOf(page).evaluate(
    async (field, [way, type]) => {
      const canvas = document.createElement("canvas");
      canvas.getContext("2d")?.fillRect(0, 0, 20, 20);
      const blob = await new Promise<Blob | null>((done) => {
        canvas.toBlob(done);
      });
      const data = new DataTransfer();
      data.items.add(new File([blob ?? ""], "a", { type }));
      const about = { bubbles: true, composed: true, cancelable: true };
      field.dispatchEvent(
        way === "drop"
          ? new DragEvent("drop", { ...about, dataTransfer: data })
          : new ClipboardEvent("paste", { ...about, clipboardData: data }),
      );
    },
    [how, kind] as const,
  );

test("When sending failed, the words and pictures were gone.", inBrowser, async (t) => {
  const page = await openBox(t);
  const field = fieldOf(page);
  const pictures = picturesOf(page);
  assert.equal(await field.inputValue(), "Half a");
  await field.fill("Half a table");

  await give(page, "paste");
  await give(page, "drop");
  await pictures.nth(1).waitFor();
  await give(page, "drop");
  await page.getByText("At most 2 pictures fit here.").waitFor();
  await pictures.first().click();
  await give(page, "drop", "text/plain");
  await page.getByText("Only PNG, JPEG and WebP").waitFor();
  assert.equal(await pictures.count(), 1);

  await field.press("Enter");
  await page.getByText("The line is broken.").waitFor();
  assert.equal(await field.inputValue(), "Half a table");
  assert.equal(await pictures.count(), 1);
  await keyOf(page).click();
  await pictures.waitFor({ state: "detached" });
  assert.equal(await field.inputValue(), "");
  assert.equal(await page.evaluate("kept()"), "");
  assert.deepEqual(await page.evaluate("sent"), Array(2).fill("Half a table + image/webp"));

  await field.fill("a".repeat(41));
  await field.press("Enter");
  await page.getByText("Too long by 1, at most 40 letters.").waitFor();
  assert.equal(await page.evaluate("sent.length"), 2, "what is too long is not sent");
});

test("A letter arrived twice, because its answer was lost.", inBrowser, async (t) => {
  const page = await openBox(t);
  const pictures = picturesOf(page);
  const send = keyOf(page);
  await give(page, "paste");
  await pictures.waitFor();

  await send.click();
  await page.getByText("The line is broken.").waitFor();
  await page.evaluate("void (holding.until = new Promise((done) => { holding.end = done; }))");
  await send.click();
  await page.getByText("Sending…").waitFor();
  await give(page, "paste");
  await pictures.nth(1).waitFor();
  await page.evaluate("holding.end()");
  await pictures.nth(1).waitFor({ state: "detached" });
  assert.equal(await pictures.count(), 1, "a picture that came meanwhile stays");

  await send.click();
  await pictures.waitFor({ state: "detached" });
  const [first, again, next] = await page.evaluate<string[]>("ids");
  assert.equal(again, first, "the same content has the same id");
  assert.notEqual(next, first, "other content is another letter");
});

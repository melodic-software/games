import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";

const { LOOK_PICTURES: folder = "pictures", LIGHT_COLORS: lightColors = "light.css" } = process.env;
mkdirSync(folder, { recursive: true });
const looks = { dark: "none", light: "none", forced: "active" } as const;
type Look = keyof typeof looks;
const screen = await onScreen(import.meta.dirname);
type Page = Awaited<ReturnType<typeof screen.openPage>>;
async function wear(page: Page, look: Look): Promise<void> {
  await page.emulateMedia({ forcedColors: looks[look] });
  if (look === "light") {
    await page.addStyleTag({ content: readFileSync(lightColors, "utf8") });
  }
}
async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(600);
  const picture = await page.screenshot({ path: join(folder, `${name}.png`) });
  assert.equal(picture.readUInt32BE(16), page.viewportSize()?.width);
}

for (const look of ["dark", "light", "forced"] as const) {
  test(`the example, ${look}`, { ...screen.inBrowser, timeout: 60_000 }, async (t) => {
    const page = await screen.openPage(t, { width: 1280, height: 800 });
    await wear(page, look);
    await shoot(page, `${look}-message-composer-1`);
    await page.getByRole("textbox", { name: "Your letter" }).evaluate(async (field) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 60, height: 40 });
      const paint = canvas.getContext("2d");
      if (paint) {
        paint.fillStyle = "teal";
        paint.fillRect(0, 0, 60, 40);
      }
      const blob = await new Promise<Blob | null>((done) => {
        canvas.toBlob(done);
      });
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([blob ?? ""], "harbor.png", { type: "image/png" }));
      const about = { bubbles: true, composed: true, cancelable: true };
      field.dispatchEvent(new DragEvent("drop", { ...about, dataTransfer }));
    });
    await page.locator(".writing-drop").first().waitFor();
    await shoot(page, `${look}-message-composer-2-picture`);
    await page.getByRole("button", { name: "Add pictures" }).first().hover();
    await shoot(page, `${look}-message-composer-3-hover`);
  });
}

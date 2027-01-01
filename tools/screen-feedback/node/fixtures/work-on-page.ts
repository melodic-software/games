import type { Page } from "playwright-core";

import type { Person } from "./person.ts";

export async function pointAt(page: Page, person: Person, selector: string): Promise<void> {
  await person.press("Point");
  const box = await page.locator(selector).boundingBox();
  await person.mark((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
}

export async function pointOn(page: Page, person: Person, x: number, y: number): Promise<void> {
  await person.press("Point");
  await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
  await page.mouse.click(x, y);
  await person.sees("Add");
}

export const dropPicture = (person: Person): Promise<unknown> =>
  person.look((root) => {
    const small =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const bytes = Uint8Array.from(atob(small), (letter) => letter.charCodeAt(0));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([bytes], "small.png", { type: "image/png" }));
    const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
    root.activeElement?.dispatchEvent(new DragEvent("drop", options));
  });

export const dropPlan = (person: Person): Promise<unknown> =>
  person.look((root) => {
    const dataTransfer = new DataTransfer();
    const bytes = Uint8Array.from({ length: 2_500_000 }, (_, at) => at % 251);
    dataTransfer.items.add(new File([bytes], "plan.csv", { type: "text/csv" }));
    const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
    root.activeElement?.dispatchEvent(new DragEvent("drop", options));
  });

export const cursorOn = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.body).cursor);

export const asksBeforeItCloses = (page: Page): Promise<boolean> =>
  page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));

export async function say(person: Person, words: string): Promise<void> {
  await person.press("Whole page");
  await person.write(words);
}

export async function sendAll(person: Person): Promise<void> {
  await person.press("Send all");
  await person.seesNoKey("Send all");
}

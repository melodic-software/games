import type { Page } from "playwright-core";

import { Refused } from "../core/refused.ts";

const patienceMilliseconds = 2500;
const coverColor = "#5b5b5b";
// Why: what lies in a private part can stand outside of its box, so it is covered by itself.
const secret = [
  'input[type="password" i]',
  '[autocomplete~="current-password" i]',
  '[autocomplete~="new-password" i]',
  '[autocomplete~="one-time-code" i]',
  '[autocomplete*="cc-" i]',
  "[data-private]",
  "[data-private] *",
].join();

/** The window as the person sees it, without the tool and with secrets covered. In Base64. */
export async function takePicture(page: Page, withMarks: boolean): Promise<string> {
  try {
    const picture = await page.screenshot({
      style: `[data-screen-feedback] { ${withMarks ? "--rest" : "opacity"}: 0 !important }`,
      mask: page.frames().map((frame) => frame.locator(secret)),
      maskColor: coverColor,
      animations: "allow",
      caret: "initial",
      timeout: patienceMilliseconds,
    });
    return picture.toString("base64");
  } catch {
    throw new Refused("no-picture", "");
  }
}

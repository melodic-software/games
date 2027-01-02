import type { Page } from "playwright-core";

function hideInFrame(selector: string): number {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    `${selector} { opacity: 0 !important; visibility: hidden !important; transition: none !important; }`,
  );
  document.adoptedStyleSheets.push(sheet);
  return document.querySelectorAll(selector).length;
}

const countShownInFrame = (selector: string): number =>
  [...document.querySelectorAll(selector)].filter((part) => getComputedStyle(part).opacity !== "0")
    .length;

async function sumOfFrames(
  page: Page,
  count: (selector: string) => number,
  selector: string,
): Promise<number> {
  const counts = await Promise.all(page.frames().map((frame) => frame.evaluate(count, selector)));
  return counts.reduce((total, one) => total + one, 0);
}

export async function refuseShownParts(page: Page, selectors: readonly string[]): Promise<void> {
  for (const selector of selectors) {
    if ((await sumOfFrames(page, countShownInFrame, selector)) > 0) {
      throw new Error(`The page shows ${selector} although it was hidden, so no video was saved.`);
    }
  }
}

export async function hideParts(page: Page, selectors: readonly string[]): Promise<void> {
  for (const selector of selectors) {
    if ((await sumOfFrames(page, hideInFrame, selector)) === 0) {
      throw new Error(`Nothing on the page matches ${selector}, so it may not be hidden.`);
    }
  }
  await refuseShownParts(page, selectors);
}

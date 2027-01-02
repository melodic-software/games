import type { Page } from "playwright-core";

const mostTries = 3;
const emptyPicture = /captureScreenshot.*Unable to capture/;
const isEmpty = (error: unknown): boolean =>
  error instanceof Error && emptyPicture.test(error.message);
const nextFrames = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

export async function pictureOf(
  page: Pick<Page, "evaluate" | "screenshot">,
  tries = mostTries,
): Promise<Uint8Array> {
  await page.evaluate(nextFrames);
  try {
    return await page.screenshot();
  } catch (error) {
    if (tries > 1 && isEmpty(error)) {
      return pictureOf(page, tries - 1);
    }
    throw error;
  }
}

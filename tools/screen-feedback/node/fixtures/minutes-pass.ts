import type { Page } from "playwright-core";

export async function minutesPass(page: Page, minutes: number): Promise<void> {
  const browser = await page.context().newCDPSession(page);
  const isOver = new Promise((resolve) => {
    browser.once("Emulation.virtualTimeBudgetExpired", resolve);
  });
  const budget = minutes * 60_000;
  await browser.send("Emulation.setVirtualTimePolicy", { policy: "advance", budget });
  await isOver;
}

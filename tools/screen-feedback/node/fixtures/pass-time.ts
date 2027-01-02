import type { Page } from "playwright-core";

export async function passTime(page: Page, seconds: number): Promise<void> {
  const driver = await page.context().newCDPSession(page);
  const isOver = new Promise((resolve) => {
    driver.once("Emulation.virtualTimeBudgetExpired", resolve);
  });
  const budget = seconds * 1000;
  await driver.send("Emulation.setVirtualTimePolicy", { policy: "advance", budget });
  await isOver;
}
export const minutesPass = (page: Page, minutes: number): Promise<void> =>
  passTime(page, minutes * 60);

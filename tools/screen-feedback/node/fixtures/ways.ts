import type { Page } from "playwright-core";

import type { Point } from "./places.ts";

export type Way = (page: Page, points: readonly Point[], before: Point) => Promise<void>;
export const nowhere: Point = { x: 0, y: 0 };
export const byMouse: Way = async ({ mouse }, [first, ...others]) => {
  await mouse.move(first?.x ?? 0, first?.y ?? 0);
  await mouse.down();
  for (const { x, y } of others) {
    await mouse.move(x, y);
  }
  await mouse.up();
};
export const byTouch: Way = async (page, points) => {
  const driver = await page.context().newCDPSession(page);
  for (const [step, point] of points.entries()) {
    const type = step === 0 ? "touchStart" : "touchMove";
    await driver.send("Input.dispatchTouchEvent", { type, touchPoints: [point] });
  }
  await driver.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
export const byKeys: Way = async ({ keyboard }, points, before) => {
  let at = before;
  async function go(far: number, [less, more]: readonly [string, string]): Promise<void> {
    const key = far < 0 ? less : more;
    for (let left = Math.abs(far); left > 0; left -= left >= 16 ? 16 : 1) {
      await keyboard.press(left >= 16 ? key : `Shift+${key}`);
    }
  }
  for (const [step, { x, y }] of points.entries()) {
    await go(x - at.x, ["ArrowLeft", "ArrowRight"]);
    await go(y - at.y, ["ArrowUp", "ArrowDown"]);
    at = { x, y };
    if (step === 0) {
      await keyboard.press("Space");
    }
  }
  await keyboard.press("Space");
};
export const byClicks: Way = async ({ mouse }, points) => {
  for (const { x, y } of [points[0], points.at(-1)] as Point[]) {
    await mouse.move(x, y);
    await mouse.click(x, y);
  }
};

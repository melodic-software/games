import type { Page } from "playwright-core";

import type { Place } from "../../browser/place.ts";

interface World {
  ball: { x: number; y: number; width: number; height: number } | undefined;
  screenFeedback: Place;
}

export const handOverBall = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const world = globalThis as unknown as World;
    world.ball = { x: 340, y: 240, width: 120, height: 120 };
    const ball = () => world.ball && { name: "Ball", box: world.ball };
    world.screenFeedback = {
      things: {
        at(point) {
          const [now, { x, y }] = [ball(), point];
          const isOn =
            now && Math.abs(x - now.box.x - 60) < 60 && Math.abs(y - now.box.y - 60) < 60;
          return isOn ? now : undefined;
        },
        find: (name) => (name === "Ball" ? ball() : undefined),
      },
    };
  });
export const moveBall = (page: Page, right: number): Promise<void> =>
  page.evaluate((far) => {
    const world = globalThis as unknown as World;
    world.ball = world.ball && { ...world.ball, x: world.ball.x + far };
    dispatchEvent(new Event("resize"));
  }, right);
export const removeBall = (page: Page): Promise<void> =>
  page.evaluate(() => {
    (globalThis as unknown as World).ball = undefined;
    dispatchEvent(new Event("resize"));
  });

export const handOverPicture = (page: Page, color: string | undefined): Promise<void> =>
  page.evaluate((wanted) => {
    (globalThis as unknown as World).screenFeedback = {
      async picture() {
        if (wanted === undefined) {
          throw new Error("The game is loading.");
        }
        const canvas = new OffscreenCanvas(innerWidth, innerHeight);
        const pen = canvas.getContext("2d");
        if (pen) {
          pen.fillStyle = wanted;
          pen.fillRect(0, 0, innerWidth, innerHeight);
        }
        return canvas.convertToBlob();
      },
    };
  }, color);

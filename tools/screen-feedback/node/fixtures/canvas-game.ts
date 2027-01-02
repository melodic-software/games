import type { Page } from "playwright-core";

import type { Adapter, Feedback } from "../../browser/adapter.ts";
import type { Box } from "../../core/shapes.ts";

interface Saved {
  readonly ballX: number;
  readonly speed: number;
}
export interface Game extends Saved {
  ballX: number;
  speed: number;
  feedback?: Feedback;
  clear?: Box;
}
interface World {
  game: Game;
  screenFeedback: Adapter;
}
export const colors = { ball: "#e8b04a", paddle: "#b8d8c0", nameOfPlayer: "#ff0000" } as const;
export const ballAtFirst = { x: 400, y: 300 } as const;

export const startGame = (page: Page): Promise<void> =>
  page.evaluate(
    ({ inks, first }) => {
      const world = globalThis as unknown as World;
      const game: Game = { ballX: first.x, speed: 3 };
      const listeners = new Set<() => void>();
      const ball = () => ({
        name: "Ball",
        box: { x: game.ballX - 60, y: first.y - 60, width: 120, height: 120 },
      });
      const paddle = () => ({
        name: "Paddle",
        box: { x: 0, y: 520, width: innerWidth, height: 80 },
      });
      const canvas = document.createElement("canvas");
      canvas.id = "field";
      canvas.style.cssText = "position: fixed; inset: 0";
      Object.assign(canvas, { width: innerWidth, height: innerHeight });
      document.body.replaceChildren(canvas);

      function paint(
        pen: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null,
        hasName: boolean,
      ): void {
        if (!pen) {
          throw new Error("There is no pen.");
        }
        pen.fillStyle = "#27465a";
        pen.fillRect(0, 0, innerWidth, innerHeight);
        pen.fillStyle = inks.ball;
        pen.beginPath();
        pen.arc(game.ballX, first.y, 60, 0, 7);
        pen.fill();
        pen.fillStyle = inks.paddle;
        pen.fillRect(0, 520, innerWidth, 80);
        if (hasName) {
          pen.fillStyle = inks.nameOfPlayer;
          pen.fillRect(20, 20, 200, 30);
        }
      }
      function change(next: Partial<Saved>): void {
        Object.assign(game, next);
        paint(canvas.getContext("2d"), true);
        for (const listener of listeners) {
          listener();
        }
      }
      change({});
      world.game = game;
      world.screenFeedback = {
        objects: {
          hitTest: ({ x, y }) =>
            [ball(), paddle()].find(
              ({ box }) =>
                x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height,
            ),
          getByName: (name) => [ball(), paddle()].find((one) => one.name === name),
        },
        state: {
          read: () => ({
            description: `Ball at ${game.ballX}, speed ${game.speed}`,
            now: { ballX: game.ballX, speed: game.speed },
          }),
          restore(now) {
            if (typeof now !== "object" || now === null || !("ballX" in now)) {
              throw new Error("This state is from another version.");
            }
            change(now as unknown as Saved);
          },
        },
        values: {
          read: () => ({
            format: "values",
            version: 1,
            subject: "canvas-game",
            values: {
              speed: {
                kind: "number",
                label: "Speed",
                group: "",
                min: 1,
                max: 9,
                step: 1,
                start: 3,
                now: game.speed,
              },
            },
          }),
          set: (_, to) => change({ speed: Number(to) }),
        },
        lists: {
          read: () => [
            {
              id: "levels",
              title: "Levels",
              entries: [
                {
                  id: "first",
                  title: "First level",
                  description: "Slow",
                  actions: [
                    { id: "start", title: "Start" },
                    { id: "delete", title: "Delete", disabledReason: "The first level stays." },
                  ],
                },
              ],
            },
          ],
          act: () => change({ ballX: 200 }),
        },
        async screenshot() {
          const picture = new OffscreenCanvas(innerWidth, innerHeight);
          paint(picture.getContext("2d"), false);
          return picture.convertToBlob();
        },
        subscribe(changed) {
          listeners.add(changed);
          return () => listeners.delete(changed);
        },
        onReady(feedback) {
          game.feedback = feedback;
          feedback.keepClear(game.clear);
        },
      };
    },
    { inks: colors, first: ballAtFirst },
  );

export const gameNow = (page: Page): Promise<Saved> =>
  page.evaluate(() => {
    const { ballX, speed } = (globalThis as unknown as World).game;
    return { ballX, speed };
  });
export const moveBallTo = (page: Page, x: number): Promise<void> =>
  page.evaluate(
    (to) => void Object.assign((globalThis as unknown as World).game, { ballX: to }),
    x,
  );
export const tellTool = (page: Page, call: "open" | "close"): Promise<void> =>
  page.evaluate((name) => (globalThis as unknown as World).game.feedback?.[name](), call);
export const beginOnBall = (page: Page): Promise<void> =>
  page.evaluate(({ x, y }) => {
    const box = { x: x - 60, y: y - 60, width: 120, height: 120 };
    (globalThis as unknown as World).game.feedback?.startComment({ name: "Ball", box });
  }, ballAtFirst);
export const keepCornerClear = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const { game } = globalThis as unknown as World;
    game.clear = { x: innerWidth - 200, y: innerHeight - 200, width: 200, height: 200 };
    game.feedback?.keepClear(game.clear);
  });

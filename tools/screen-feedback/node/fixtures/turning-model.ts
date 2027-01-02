import type { Page } from "playwright-core";

import type { Adapter } from "../../browser/adapter.ts";
import type { Point } from "../../core/shapes.ts";

export type Spot = readonly [number, number, number];
interface Side {
  readonly name: string;
  readonly color: string;
  readonly axis: 0 | 2;
  readonly at: number;
}
export interface View {
  readonly degrees: number;
  readonly distance: number;
}
export interface Model {
  show(view: Partial<View>): void;
  replace(version: number, withoutSide: string): void;
  onScreen(spot: Spot): Point;
  spotAt(point: Point): Spot | undefined;
  view: View;
}
interface World {
  model: Model;
  screenFeedback: Adapter;
}
export const firstView: View = { degrees: 20, distance: 6 };

/** A wagon of four sides in perspective, turned by its camera, as a viewer of 3D models shows it. */
export const startModel = (page: Page): Promise<void> =>
  page.evaluate((first) => {
    const world = globalThis as unknown as World;
    const half: Spot = [1.5, 0.7, 1];
    const focus = 900;
    let version = 1;
    let sides: readonly Side[] = [
      { name: "Left door", color: "#c8553d", axis: 2, at: 1 },
      { name: "Right door", color: "#588b8b", axis: 2, at: -1 },
      { name: "Hood", color: "#f28f3b", axis: 0, at: 1 },
      { name: "Tailgate", color: "#93b7be", axis: 0, at: -1 },
    ];
    const listeners = new Set<() => void>();
    const canvas = document.createElement("canvas");
    canvas.id = "view";
    canvas.style.cssText = "position: fixed; inset: 0";
    Object.assign(canvas, { width: innerWidth, height: innerHeight });
    document.body.replaceChildren(canvas);

    function turned([x, y, z]: Spot, by: number): Spot {
      const angle = (by * Math.PI) / 180;
      const [sine, cosine] = [Math.sin(angle), Math.cos(angle)];
      return [x * cosine + z * sine, y, z * cosine - x * sine];
    }
    function onScreen(spot: Spot): Point {
      const [x, y, z] = turned(spot, model.view.degrees);
      const size = focus / (model.view.distance - z);
      return { x: innerWidth / 2 + x * size, y: innerHeight / 2 - y * size };
    }
    const camera = (): Spot => turned([0, 0, model.view.distance], -model.view.degrees);
    const isFacing = ({ axis, at }: Side): boolean => at * camera()[axis] > half[axis];
    const cornersOf = ({ axis, at }: Side): Spot[] =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([across = 0, up = 0]) =>
        axis === 2
          ? [across * half[0], up * half[1], at * half[2]]
          : [at * half[0], up * half[1], across * half[2]],
      );
    function boxOf(side: Side) {
      const corners = cornersOf(side).map(onScreen);
      const [left, top] = [
        Math.min(...corners.map(({ x }) => x)),
        Math.min(...corners.map(({ y }) => y)),
      ];
      const width = Math.max(...corners.map(({ x }) => x)) - left;
      const height = Math.max(...corners.map(({ y }) => y)) - top;
      return { x: left, y: top, width, height };
    }
    function spotUnder({ x, y }: Point, { axis, at }: Side): Spot | undefined {
      const from = camera();
      const ray = turned(
        [(x - innerWidth / 2) / focus, (innerHeight / 2 - y) / focus, -1],
        -model.view.degrees,
      );
      const far = (at * half[axis] - from[axis]) / ray[axis];
      const spot: Spot = [from[0] + far * ray[0], from[1] + far * ray[1], from[2] + far * ray[2]];
      const isOn = spot.every((one, index) => Math.abs(one) <= (half[index] ?? 0) + 1e-9);
      return isOn ? spot : undefined;
    }
    function paint(): void {
      const pen = canvas.getContext("2d");
      if (!pen) {
        throw new Error("There is no pen.");
      }
      pen.fillStyle = "#1f2a33";
      pen.fillRect(0, 0, innerWidth, innerHeight);
      for (const side of sides.filter(isFacing)) {
        pen.fillStyle = side.color;
        pen.beginPath();
        for (const corner of cornersOf(side)) {
          const { x, y } = onScreen(corner);
          pen.lineTo(x, y);
        }
        pen.fill();
      }
      for (const listener of listeners) {
        listener();
      }
    }
    const model: Model = {
      view: first,
      onScreen,
      spotAt(point) {
        const spots = sides.filter(isFacing).map((side) => spotUnder(point, side));
        return spots.find((spot) => spot !== undefined);
      },
      show(view) {
        model.view = { ...model.view, ...view };
        paint();
      },
      replace(next, withoutSide) {
        version = next;
        sides = sides.filter(({ name }) => name !== withoutSide);
        paint();
      },
    };
    world.model = model;
    world.screenFeedback = {
      objects: {
        hitTest(point) {
          for (const side of sides.filter(isFacing)) {
            const spot = spotUnder(point, side);
            if (spot) {
              return { name: side.name, box: boxOf(side), anchor: spot };
            }
          }
          return undefined;
        },
        getByName(name, anchor) {
          const side = sides.find((one) => one.name === name);
          return (
            side && {
              name,
              box: { ...onScreen(anchor as unknown as Spot), width: 0, height: 0 },
              isHidden: !isFacing(side),
            }
          );
        },
        async show(name) {
          const side = sides.find((one) => one.name === name);
          while (
            side &&
            !(isFacing(side) && Math.abs(camera()[side.axis]) > model.view.distance * 0.9)
          ) {
            model.show({ degrees: model.view.degrees + 5 });
            await new Promise(requestAnimationFrame);
          }
        },
      },
      state: {
        read: () => ({ description: `Wagon, version ${version}`, now: { ...model.view } }),
        restore: (now) => model.show(now as unknown as View),
      },
      subscribe(changed) {
        listeners.add(changed);
        return () => listeners.delete(changed);
      },
    };
    paint();
  }, firstView);

export const showModel = (page: Page, view: Partial<View>): Promise<void> =>
  page.evaluate((next) => (globalThis as unknown as World).model.show(next), view);
export const viewNow = (page: Page): Promise<View> =>
  page.evaluate(() => (globalThis as unknown as World).model.view);
export const replaceModel = (page: Page, version: number, withoutSide: string): Promise<void> =>
  page.evaluate(([next, side]) => (globalThis as unknown as World).model.replace(next, side), [
    version,
    withoutSide,
  ] as const);
export const onScreen = (page: Page, spot: Spot): Promise<Point> =>
  page.evaluate((one) => (globalThis as unknown as World).model.onScreen(one), spot);
export const spotAt = (page: Page, point: Point): Promise<Spot | undefined> =>
  page.evaluate((one) => (globalThis as unknown as World).model.spotAt(one), point);

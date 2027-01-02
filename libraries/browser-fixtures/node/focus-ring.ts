import type { Page } from "playwright-core";
import { PNG } from "pngjs";

import type { Box, Picture } from "./ink.ts";
import { pictureOf } from "./picture-of-page.ts";

type Color = readonly [red: number, green: number, blue: number];
const sides = ["top", "right", "bottom", "left"] as const;
type Side = (typeof sides)[number];

const colorAt = ({ width, data }: Picture, x: number, y: number): Color => {
  const at = 4 * (y * width + x);
  return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
};
const isIn = ({ width, height }: Picture, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < width && y < height;
const apart = (one: Color, other: Color): number =>
  Math.max(...one.map((part, at) => Math.abs(part - (other[at] ?? 0))));
const lightnessOf = (color: Color): number => {
  const [red = 0, green = 0, blue = 0] = color
    .map((part) => part / 255)
    .map((part) => (part <= 0.040_45 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const contrast = (one: Color, other: Color): number => {
  const [dark = 0, light = 0] = [lightnessOf(one), lightnessOf(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
};

interface Band {
  readonly width: number;
  readonly color: Color;
  readonly outside: number;
  readonly inside: number;
}
const leastChange = 40;
const mostWidthApart = 0.6;
const reach = 12;
const depth = 6;
function lineInto({ left, top, right, bottom }: Box, side: Side, along: number, scale: number) {
  const x = Math.round((left + (right - left) * along) * scale);
  const y = Math.round((top + (bottom - top) * along) * scale);
  const edges = [left, top, right, bottom].map((edge) => Math.round(edge * scale));
  const [first = 0, upper = 0, last = 0, lower = 0] = edges;
  return Array.from({ length: (reach + depth) * scale }, (_, step) => {
    const far = reach * scale - 1 - step;
    const places = {
      top: [x, upper - 1 - far],
      bottom: [x, lower + far],
      left: [first - 1 - far, y],
      right: [last + far, y],
    } as const;
    return places[side];
  });
}
function bandOn(
  rest: Picture,
  focus: Picture,
  line: readonly (readonly [number, number])[],
  scale: number,
): Band | undefined {
  const places = line.filter(([x, y]) => isIn(rest, x, y));
  const runs: number[][] = [[]];
  for (const [at, [x, y]] of places.entries()) {
    if (apart(colorAt(rest, x, y), colorAt(focus, x, y)) > leastChange) {
      runs.at(-1)?.push(at);
    } else {
      runs.push([]);
    }
  }
  const run = runs.reduce((most, one) => (one.length > most.length ? one : most));
  const colorOf = (at: number): Color | undefined => {
    const place = places[Math.round(at)];
    return place && colorAt(focus, place[0], place[1]);
  };
  const own = colorOf(run[Math.floor(run.length / 2)] ?? -1);
  if (!own) {
    return undefined;
  }
  const beside = (at: number): number => contrast(own, colorOf(at) ?? own);
  return {
    width: run.length / scale,
    color: own,
    outside: beside((run[0] ?? 0) - scale),
    inside: beside((run.at(-1) ?? 0) + scale),
  };
}
const named = (color: Color): string =>
  `#${color.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
const bestOf = ({ outside, inside }: Band): number => Math.max(outside, inside);
const hasRoomFor = ({ width, height }: Picture, box: Box, scale: number): Side[] => {
  const room = {
    top: box.top,
    left: box.left,
    right: width / scale - box.right,
    bottom: height / scale - box.bottom,
  };
  return sides.filter((side) => room[side] >= reach / 2);
};
const ringOf = (
  rest: Picture,
  focus: Picture,
  box: Box,
  scale: number,
): Partial<Record<Side, Band>> =>
  Object.fromEntries(
    sides.flatMap((side) => {
      const bands = [0.3, 0.5, 0.7].flatMap(
        (along) => bandOn(rest, focus, lineInto(box, side, along, scale), scale) ?? [],
      );
      const [, usual] = bands.toSorted((a, b) => b.width - a.width);
      const [clearest] = bands.toSorted((a, b) => bestOf(b) - bestOf(a));
      return usual && clearest ? [[side, { ...clearest, width: usual.width }]] : [];
    }),
  );
interface RingFault {
  readonly name: string;
  readonly missing?: readonly Side[];
  readonly colors?: readonly string[];
  readonly contrast?: number;
  readonly width?: number;
}
function faultsOfRing(
  name: string,
  ring: Partial<Record<Side, Band>>,
  seen: readonly Side[],
): RingFault[] {
  const bands = Object.values(ring);
  const missing = seen.filter((side) => (ring[side]?.width ?? 0) < 1);
  const [first, ...others] = bands.map(({ color }) => color);
  const colors = others.filter((color) => first && apart(color, first) > leastChange);
  const weakest = Math.min(...bands.map(bestOf));
  return [
    ...(missing.length > 0 ? [{ name, missing }] : []),
    ...(first && colors.length > 0 ? [{ name, colors: [first, ...colors].map(named) }] : []),
    ...(weakest < 3 ? [{ name, contrast: weakest }] : []),
  ];
}

const shoot = async (page: Page): Promise<Picture> =>
  PNG.sync.read(Buffer.from(await pictureOf(page)));

export async function ringFaults(page: Page, controls: string): Promise<RingFault[]> {
  const scale = await page.evaluate(() => devicePixelRatio);
  await page.keyboard.press("Shift");
  const faults: RingFault[] = [];
  const widths = new Map<number, string>();
  for (const control of await page.locator(controls).all()) {
    const isReached = await control.evaluate(
      (one: HTMLElement) => one.tabIndex >= 0 && one.checkVisibility({ visibilityProperty: true }),
    );
    if (!isReached) {
      continue;
    }
    await control.scrollIntoViewIfNeeded();
    const rest = await shoot(page);
    await control.focus();
    const { name, box } = await control.evaluate((one) => {
      const ringed = one.closest(".takes-ring") ?? one;
      const { left, top, right, bottom } = ringed.getBoundingClientRect();
      const words = one.ariaLabel ?? one.textContent?.trim() ?? "";
      return {
        name: [one.getAttribute("class") || one.localName, words].join(),
        box: { left, top, right, bottom },
      };
    });
    const ring = ringOf(rest, await shoot(page), box, scale);
    faults.push(...faultsOfRing(name, ring, hasRoomFor(rest, box, scale)));
    for (const { width } of Object.values(ring)) {
      widths.set(width, name);
    }
    await control.evaluate((one: HTMLElement) => one.blur());
  }
  const all = [...widths].toSorted(([one], [other]) => one - other);
  const ends = [all.at(0), all.at(-1)].flatMap((end) =>
    end ? [{ width: end[0], name: end[1] }] : [],
  );
  const [thin = 0, thick = 0] = ends.map(({ width }) => width);
  return thick - thin > mostWidthApart ? [...faults, ...ends] : faults;
}

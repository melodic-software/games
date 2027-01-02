/** A picture of a page, as a reader of PNG files gives it: four numbers for each pixel. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
type Color = readonly [red: number, green: number, blue: number];
export const sides = ["top", "right", "bottom", "left"] as const;
type Side = (typeof sides)[number];

export const colorAt = ({ width, data }: Picture, x: number, y: number): Color => {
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
export const contrast = (one: Color, other: Color): number => {
  const [dark = 0, light = 0] = [lightnessOf(one), lightnessOf(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
};

export interface Difference {
  /** How many pixels differ. */
  readonly count: number;
  /** Where the largest coherent part of them lies from top to bottom, in the pixels of the page. */
  readonly rows: { readonly top: number; readonly bottom: number } | undefined;
  /** The outermost places that differ clearly, in the pixels of the picture. */
  readonly ends: Box | undefined;
  /** The contrast between the two pictures, where it is the strongest. */
  readonly contrast: number;
}
const seenApart = 8;
function largestPart(rows: ReadonlySet<number>, scale: number): Difference["rows"] {
  let best: [number, number] | undefined;
  let start: number | undefined;
  for (const row of [...rows].sort((a, b) => a - b)) {
    start = start !== undefined && rows.has(row - 1) ? start : row;
    if (!best || row - start > best[1] - best[0]) {
      best = [start, row];
    }
  }
  return best && { top: best[0] / scale, bottom: (best[1] + 1) / scale };
}
function endsOf(strongest: ReadonlyMap<number, number>): readonly [number, number] | undefined {
  const clear = 0.35 * Math.max(...strongest.values());
  const places = [...strongest].flatMap(([place, far]) => (far >= clear ? [place] : []));
  return places.length > 0 ? [Math.min(...places), Math.max(...places) + 1] : undefined;
}
/** What differs between two pictures of one size inside a box of the page. */
export function differenceIn(
  one: Picture,
  other: Picture,
  { left, top, right, bottom }: Box,
  scale: number,
): Difference {
  const [first, upper] = [left, top].map((edge) => Math.max(0, Math.round(edge * scale)));
  const last = Math.min(one.width, Math.round(right * scale));
  const lower = Math.min(one.height, Math.round(bottom * scale));
  const strongest = new Map<number, number>();
  const strongestAcross = new Map<number, number>();
  const strengths: number[] = [];
  for (let y = upper ?? 0; y < lower; y += 1) {
    for (let x = first ?? 0; x < last; x += 1) {
      const [now, before] = [colorAt(one, x, y), colorAt(other, x, y)];
      const far = apart(now, before);
      if (far > seenApart) {
        strongest.set(y, Math.max(far, strongest.get(y) ?? 0));
        strongestAcross.set(x, Math.max(far, strongestAcross.get(x) ?? 0));
        strengths.push(contrast(now, before));
      }
    }
  }
  strengths.sort((a, b) => b - a);
  const count = strengths.length;
  const clear = 0.35 * Math.max(...strongest.values());
  const rows = new Set([...strongest].flatMap(([row, far]) => (far >= clear ? [row] : [])));
  const [down, across] = [endsOf(strongest), endsOf(strongestAcross)];
  return {
    count,
    ends: down && across && { left: across[0], top: down[0], right: across[1], bottom: down[1] },
    rows: largestPart(rows, scale),
    contrast: strengths[Math.min(2, count - 1)] ?? 1,
  };
}

/** One side of a focus ring. */
export interface Band {
  readonly width: number;
  readonly color: string;
  /** Its contrast to what lies beside it, on the side away from the control and toward it. */
  readonly outside: number;
  readonly inside: number;
}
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
    if (apart(colorAt(rest, x, y), colorAt(focus, x, y)) > 40) {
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
    color: `#${own.map((part) => part.toString(16).padStart(2, "0")).join("")}`,
    outside: beside((run[0] ?? 0) - scale),
    inside: beside((run.at(-1) ?? 0) + scale),
  };
}
/** The focus ring of a control, on each side where at least two of three places show it. */
export const ringOf = (
  rest: Picture,
  focus: Picture,
  box: Box,
  scale: number,
): Partial<Record<Side, Band>> =>
  Object.fromEntries(
    sides.flatMap((side) => {
      const [, second] = [0.3, 0.5, 0.7]
        .flatMap((along) => bandOn(rest, focus, lineInto(box, side, along, scale), scale) ?? [])
        .sort((a, b) => b.width - a.width);
      return second ? [[side, second]] : [];
    }),
  );
/** What a person cannot see of a focus ring. */
export function faultsOfRing(ring: Partial<Record<Side, Band>>): string[] {
  const bands = Object.values(ring);
  const missing = sides.filter((side) => (ring[side]?.width ?? 0) < 1);
  const colors = new Set(bands.map(({ color }) => color));
  const partsOf = (color: string): number[] =>
    [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const channels = [0, 1, 2].map((at) => [...colors].map((color) => partsOf(color)[at] ?? 0));
  const isOneColor = channels.every((all) => Math.max(...all) - Math.min(...all) <= 12);
  const weakest = Math.min(...bands.map(({ outside, inside }) => Math.max(outside, inside)));
  return [
    ...(missing.length > 0 ? [`the ring is not seen at: ${missing.join(", ")}`] : []),
    ...(colors.size > 1 && !isOneColor
      ? [`the ring has several colors: ${[...colors].join(", ")}`]
      : []),
    ...(bands.length > 0 && weakest < 3
      ? [`the ring has a contrast of ${weakest.toFixed(1)}`]
      : []),
  ];
}

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Size {
  readonly width: number;
  readonly height: number;
}
/** Points in pixels of the thing that they are drawn on, which had this size then. */
export interface Shape {
  readonly points: readonly Point[];
  readonly isClosed: boolean;
  readonly size: Size;
}

const whole = ({ x, y }: Point): string => `${Math.round(x)} ${Math.round(y)}`;

/** The way of a line as SVG writes it. A single point is a line without a length. */
export function pathOf(points: readonly Point[], isClosed = false): string {
  const [first, ...others] = points.map(whole);
  const line = others.length === 0 ? "h0" : others.map((point) => `L${point}`).join("");
  return first === undefined ? "" : `M${first}${line}${isClosed ? "z" : ""}`;
}

export const svgOf = ({ points, isClosed, size }: Shape): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(size.width)} ${Math.round(size.height)}"><path d="${pathOf(points, isClosed)}"/></svg>`;

/** Reads what `svgOf` wrote. */
export function shapeOf(svg: string): Shape | undefined {
  const [, width, height] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg) ?? [];
  const path = / d="([^"]+)"/.exec(svg)?.[1] ?? "";
  const points = [...path.matchAll(/[ML](-?\d+) (-?\d+)/g)].map(([, x, y]) => ({
    x: Number(x),
    y: Number(y),
  }));
  return points.length === 0
    ? undefined
    : {
        points,
        isClosed: path.endsWith("z"),
        size: { width: Number(width), height: Number(height) },
      };
}

export function kindOf({ points, isClosed }: Shape): "point" | "rectangle" | "drawing" {
  if (points.length === 1) {
    return "point";
  }
  return isClosed ? "rectangle" : "drawing";
}

export const cornersOf = (one: Point, other: Point): Point[] => [
  one,
  { x: other.x, y: one.y },
  other,
  { x: one.x, y: other.y },
];

export const distance = (one: Point, other: Point): number =>
  Math.hypot(one.x - other.x, one.y - other.y);

function distanceFromLine(point: Point, from: Point, to: Point): number {
  const length = distance(from, to);
  if (length === 0) {
    return distance(point, from);
  }
  const along =
    ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length ** 2;
  const share = Math.min(1, Math.max(0, along));
  return distance(point, {
    x: from.x + share * (to.x - from.x),
    y: from.y + share * (to.y - from.y),
  });
}

/** Leaves out the points that nobody would miss (Ramer, Douglas and Peucker). An agent has to read the others. */
export function simplified(points: readonly Point[], tolerance = 2): readonly Point[] {
  const [from, to] = [points[0], points.at(-1)];
  if (!from || !to || points.length < 3) {
    return points;
  }
  const away = points.map((point) => distanceFromLine(point, from, to));
  const farthest = Math.max(...away);
  if (farthest <= tolerance) {
    return [from, to];
  }
  const middle = away.indexOf(farthest);
  return [
    ...simplified(points.slice(0, middle + 1), tolerance).slice(0, -1),
    ...simplified(points.slice(middle), tolerance),
  ];
}

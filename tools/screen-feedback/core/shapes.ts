export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Size {
  readonly width: number;
  readonly height: number;
}
export interface Box extends Point, Size {}
export const sidesOf = ({ x, y, width, height }: Box) => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
});
export const isTouching = (one: Box, other: Box, room = 0): boolean =>
  one.x < other.x + other.width + room &&
  other.x < one.x + one.width + room &&
  one.y < other.y + other.height + room &&
  other.y < one.y + one.height + room;
export function commonArea(one: Box, other: Box): number {
  const across = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x);
  const down = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
  return Math.max(0, across) * Math.max(0, down);
}
export interface Drawing {
  readonly kind: "point" | "rectangle" | "ellipse" | "drawing";
  readonly points: readonly Point[];
}
export interface Shape extends Drawing {
  readonly size: Size;
}

const whole = ({ x, y }: Point): string => `${Math.round(x)} ${Math.round(y)}`;

export function pathOf(points: readonly Point[], isClosed = false): string {
  const [first, ...others] = points.map(whole);
  const line = others.length === 0 ? "h0" : others.map((point) => `L${point}`).join("");
  return first === undefined ? "" : `M${first}${line}${isClosed ? "z" : ""}`;
}

export function boxAround(points: readonly Point[]): Box {
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function ellipseIn(points: readonly Point[]): Point & { readonly rx: number; readonly ry: number } {
  const { x, y, width, height } = boxAround(points);
  const [rx, ry] = [width / 2, height / 2];
  return { x: x + rx, y: y + ry, rx, ry };
}

export function pathOfDrawing({ kind, points }: Drawing): string {
  if (kind !== "ellipse") {
    return pathOf(points, kind === "rectangle");
  }
  const { x, y, rx, ry } = ellipseIn(points);
  return `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
}

function elementOf({ kind, points }: Drawing): string {
  if (kind !== "ellipse") {
    return `<path d="${pathOf(points, kind === "rectangle")}"/>`;
  }
  const { x, y, rx, ry } = ellipseIn(
    points.map((point) => ({ x: Math.round(point.x), y: Math.round(point.y) })),
  );
  return `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
}

export const svgOf = ({ size, ...drawing }: Shape): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(size.width)} ${Math.round(size.height)}">${elementOf(drawing)}</svg>`;

function pathIn(svg: string): Drawing | undefined {
  const path = / d="([^"]+)"/.exec(svg)?.[1] ?? "";
  const points = [...path.matchAll(/[ML](-?\d+) (-?\d+)/g)].map(([, x, y]) => ({
    x: Number(x),
    y: Number(y),
  }));
  if (points.length < 2) {
    return points.length === 0 ? undefined : { kind: "point", points };
  }
  return { kind: path.endsWith("z") ? "rectangle" : "drawing", points };
}

function drawingIn(svg: string): Drawing | undefined {
  const [ellipse] = /<ellipse [^<>]+>/.exec(svg) ?? [];
  if (!ellipse) {
    return pathIn(svg);
  }
  const [x = 0, y = 0, rx = 0, ry = 0] = ["cx", "cy", "rx", "ry"].map((name) =>
    Number(new RegExp(` ${name}="([^"]+)"`).exec(ellipse)?.[1]),
  );
  return { kind: "ellipse", points: cornersOf({ x: x - rx, y: y - ry }, { x: x + rx, y: y + ry }) };
}

export function shapeOf(svg: string): Shape | undefined {
  const [, width, height] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg) ?? [];
  const drawing = drawingIn(svg);
  return drawing && { ...drawing, size: { width: Number(width), height: Number(height) } };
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

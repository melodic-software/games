import { type Box, boxAround, commonArea, type Drawing, type Point, type Shape } from "./shapes.ts";

export interface Around {
  readonly shape: Shape;
  readonly now: Box;
}
interface Thing {
  readonly before: Box;
  readonly now: Box;
}
interface Stretch {
  readonly from: number;
  readonly to: number;
}
const across = ({ x, width }: Box): Stretch => ({ from: x, to: x + width });
const down = ({ y, height }: Box): Stretch => ({ from: y, to: y + height });
const lengthOf = ({ from, to }: Stretch): number => to - from;
const cornersOfBox = ({ x, y, width, height }: Box): Point[] =>
  [x, x + width].flatMap((one) => [y, y + height].map((other) => ({ x: one, y: other })));
const wholeOf = (boxes: readonly Box[]): Box => boxAround(boxes.flatMap(cornersOfBox));

export const isAround = ({ kind, points, size }: Shape): boolean =>
  kind !== "point" &&
  commonArea(boxAround(points), { x: 0, y: 0, ...size }) > (size.width * size.height) / 2;

const slack = 1;
const isWithin = (inner: Stretch, outer: Stretch): boolean =>
  inner.from >= outer.from - slack && inner.to <= outer.to + slack;
const holds = (outer: Box, inner: Box): boolean =>
  isWithin(across(inner), across(outer)) && isWithin(down(inner), down(outer));

function withoutOverhang({ before, now }: Thing, drawn: Box): Thing {
  const [left, top] = [Math.max(0, drawn.x - before.x), Math.max(0, drawn.y - before.y)];
  const right = Math.max(0, before.x + before.width - drawn.x - drawn.width);
  const bottom = Math.max(0, before.y + before.height - drawn.y - drawn.height);
  const cut = ({ x, y, width, height }: Box): Box => ({
    x: x + left,
    y: y + top,
    width: width - left - right,
    height: height - top - bottom,
  });
  return { before: cut(before), now: cut(now) };
}

function withMargins(drawn: Stretch, before: Stretch, now: Stretch): Stretch {
  const scale = lengthOf(now) / (lengthOf(before) || 1);
  const kept = (margin: number): number => (margin < 0 ? margin * scale : margin);
  return {
    from: now.from - kept(before.from - drawn.from),
    to: now.to + kept(drawn.to - before.to),
  };
}

function reachIn({ x, y, width, height }: Box, thing: Box): number {
  const [right, below] = [width / 2 || 1, height / 2 || 1];
  return Math.max(
    ...cornersOfBox(thing).map((corner) =>
      Math.hypot((corner.x - x - right) / right, (corner.y - y - below) / below),
    ),
  );
}
function grown({ x, y, width, height }: Box, by: number): Box {
  const [more, higher] = [(width * (by - 1)) / 2, (height * (by - 1)) / 2];
  return { x: x - more, y: y - higher, width: width * by, height: height * by };
}

function boxNow(kind: Drawing["kind"], drawn: Box, things: readonly Thing[]): Box {
  const inside = things.filter(({ before }) => holds(drawn, before));
  const own = inside.length > 0 ? inside.map((one) => withoutOverhang(one, drawn)) : things;
  const [before, now] = [wholeOf(own.map((one) => one.before)), wholeOf(own.map((one) => one.now))];
  const { from: x, to: right } = withMargins(across(drawn), across(before), across(now));
  const { from: y, to: bottom } = withMargins(down(drawn), down(before), down(now));
  const box = { x, y, width: right - x, height: bottom - y };
  const growth = own.map((one) => reachIn(box, one.now) / Math.max(1, reachIn(drawn, one.before)));
  return kind === "ellipse" ? grown(box, Math.max(1, ...growth)) : box;
}

export function drawnAround([first, ...others]: readonly [Around, ...Around[]]): Drawing {
  const { kind, points } = first.shape;
  const { x, y, ...size } = boxAround(points);
  const things = [first, ...others].map(({ shape, now }) => {
    const corner = boxAround(shape.points);
    return { before: { x: -corner.x, y: -corner.y, ...shape.size }, now };
  });
  const box = boxNow(kind, { x: 0, y: 0, ...size }, things);
  const [wide, high] = [box.width / (size.width || 1), box.height / (size.height || 1)];
  return {
    kind,
    points: points.map((point) => ({
      x: box.x + (point.x - x) * wide,
      y: box.y + (point.y - y) * high,
    })),
  };
}

export function drawnWithin({ kind, points, size }: Shape, now: Box): Drawing {
  const [wide, high] = [now.width / (size.width || 1), now.height / (size.height || 1)];
  return { kind, points: points.map(({ x, y }) => ({ x: now.x + x * wide, y: now.y + y * high })) };
}

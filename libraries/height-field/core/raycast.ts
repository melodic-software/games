import type { HeightField } from "./height-field.ts";
import { clampedHeight } from "./interpolation.ts";

type Vector = readonly [x: number, y: number, z: number];

export interface Ray {
  readonly origin: Vector;
  readonly direction: Vector;
}

export interface RaycastHit {
  readonly point: Vector;
  readonly distance: number;
}

interface Interval {
  readonly from: number;
  readonly to: number;
}

const overlap = (origin: number, direction: number, min: number, max: number): Interval => {
  if (direction === 0) {
    const isBetween = origin >= min && origin < max;
    return isBetween
      ? { from: Number.NEGATIVE_INFINITY, to: Number.POSITIVE_INFINITY }
      : { from: Number.POSITIVE_INFINITY, to: Number.NEGATIVE_INFINITY };
  }
  const toMin = (min - origin) / direction;
  const toMax = (max - origin) / direction;
  return { from: Math.min(toMin, toMax), to: Math.max(toMin, toMax) };
};

function* centerLineCrossings(
  origin: number,
  direction: number,
  min: number,
  cellSize: number,
  { from, to }: Interval,
): Generator<number> {
  if (direction === 0) {
    return;
  }
  const lineAt = (distance: number): number =>
    (origin + direction * distance - min) / cellSize - 0.5;
  const step = direction > 0 ? 1 : -1;
  const last = lineAt(to) * step;
  for (let line = Math.ceil(lineAt(from) * step); line <= last; line += 1) {
    yield (min + (line * step + 0.5) * cellSize - origin) / direction;
  }
}

function* merged(first: Generator<number>, second: Generator<number>): Generator<number> {
  let one = first.next();
  let other = second.next();
  while (!(one.done && other.done)) {
    if (other.done || (!one.done && one.value <= other.value)) {
      yield one.value as number;
      one = first.next();
    } else {
      yield other.value;
      other = second.next();
    }
  }
}

function firstRoot(start: number, middle: number, end: number): number | undefined {
  const quadratic = 2 * (start + end) - 4 * middle;
  const linear = 4 * middle - 3 * start - end;
  const discriminant = linear * linear - 4 * quadratic * start;
  if (discriminant < 0) {
    return end <= 0 ? 1 : undefined;
  }
  const share = (2 * start) / (Math.sqrt(discriminant) - linear);
  if (share >= 0 && share <= 1) {
    return share;
  }
  return end <= 0 ? 1 : undefined;
}

export function raycast(
  field: HeightField,
  { origin, direction }: Ray,
  maxDistance: number,
): RaycastHit | undefined {
  const [x, y, z] = origin;
  const [alongX, alongY, alongZ] = direction;
  const length = Math.sqrt(alongX * alongX + alongY * alongY + alongZ * alongZ);
  const isRay = length > 0 && [...origin, length].every(Number.isFinite);
  if (!(isRay && maxDistance >= 0 && Number.isFinite(maxDistance))) {
    throw new RangeError(
      "A ray needs a finite origin, a direction, and a finite maximum distance.",
    );
  }
  const { columns, rows, cellSize, minX, minZ } = field;
  const [unitX, unitY, unitZ] = [alongX / length, alongY / length, alongZ / length];
  const insideX = overlap(x, unitX, minX, minX + columns * cellSize);
  const insideZ = overlap(z, unitZ, minZ, minZ + rows * cellSize);
  const inside = {
    from: Math.max(0, insideX.from, insideZ.from),
    to: Math.min(maxDistance, insideX.to, insideZ.to),
  };
  if (!(inside.from <= inside.to)) {
    return undefined;
  }
  const clearance = (distance: number): number =>
    y + unitY * distance - clampedHeight(field, x + unitX * distance, z + unitZ * distance);
  const hit = (distance: number): RaycastHit => ({
    point: [x + unitX * distance, y + unitY * distance, z + unitZ * distance],
    distance,
  });

  let from = inside.from;
  let start = clearance(from);
  if (start <= 0) {
    return hit(from);
  }
  const crossings = merged(
    centerLineCrossings(x, unitX, minX, cellSize, inside),
    centerLineCrossings(z, unitZ, minZ, cellSize, inside),
  );
  const patchEnds = function* (): Generator<number> {
    yield* crossings;
    yield inside.to;
  };
  for (const to of patchEnds()) {
    if (to > from) {
      const end = clearance(to);
      const share = firstRoot(start, clearance((from + to) / 2), end);
      if (share !== undefined) {
        return hit(from + (to - from) * share);
      }
      from = to;
      start = end;
    }
  }
  return undefined;
}

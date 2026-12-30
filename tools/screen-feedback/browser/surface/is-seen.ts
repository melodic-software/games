import type { Point } from "../../core/shapes.ts";
import { showsNothing } from "./things.ts";

const probes = [
  [0.5, 0.5],
  [0.25, 0.5],
  [0.75, 0.5],
  [0.5, 0.25],
  [0.5, 0.75],
] as const;

function pointsIn({ left, top, right, bottom }: DOMRect): Point[] {
  const [west, east] = [Math.max(left, 0), Math.min(right, innerWidth - 1)];
  const [north, south] = [Math.max(top, 0), Math.min(bottom, innerHeight - 1)];
  if (west > east || north > south) {
    return [];
  }
  const all = probes.map(([x, y]) => ({
    x: west + x * (east - west),
    y: north + y * (south - north),
  }));
  return west === east && north === south ? all.slice(0, 1) : all;
}

// Why: the browser never finds such a thing under a point, only what is behind it.
const isPassedOver = (element: Element): boolean =>
  element instanceof SVGElement ||
  getComputedStyle(element).pointerEvents === "none" ||
  element.closest("[inert]") !== null;

function isSeenAt(element: Element, { x, y }: Point, host: Element): boolean {
  // Why: nearly always this answers it, and the browser finds the first thing much faster than all.
  if (element.contains(document.elementFromPoint(x, y))) {
    return true;
  }
  for (const one of document.elementsFromPoint(x, y)) {
    if (element.contains(one)) {
      return true;
    }
    if (one.contains(element)) {
      return isPassedOver(element);
    }
    if (one !== host && !showsNothing(one)) {
      return false;
    }
  }
  return false;
}

/** Whether most of a place is in the window, inside of all that clips it, and beneath nothing. */
export function isSeen(element: Element, boxes: readonly DOMRect[], host: Element): boolean {
  const points = boxes.flatMap(pointsIn);
  const half = points.length / 2;
  let [seen, unseen] = [0, 0];
  for (const point of points) {
    if (isSeenAt(element, point, host)) {
      seen += 1;
    } else {
      unseen += 1;
    }
    // Why: this runs for each mark in each picture of a page that moves.
    if (seen > half || unseen >= half) {
      break;
    }
  }
  return seen > half;
}

import type { Point } from "../../core/shapes.ts";

const space = "http://www.w3.org/2000/svg";

export interface Line {
  readonly node: SVGSVGElement;
  draw(path: string): void;
  isNear(point: Point): boolean;
  isAround(point: Point): boolean;
}

export function line(kind: string): Line {
  const node = document.createElementNS(space, "svg");
  node.setAttribute("class", `line ${kind}`);
  const strokeOf = (name: string): SVGPathElement => {
    const path = document.createElementNS(space, "path");
    path.setAttribute("class", name);
    return path;
  };
  const edge = strokeOf("edge");
  const strokes = [edge, strokeOf("ink")];
  node.append(...strokes);
  return {
    node,
    draw(path) {
      for (const stroke of strokes) {
        stroke.setAttribute("d", path);
      }
    },
    isNear: ({ x, y }) => edge.isPointInStroke(new DOMPoint(x, y)),
    isAround: ({ x, y }) => edge.isPointInFill(new DOMPoint(x, y)),
  };
}

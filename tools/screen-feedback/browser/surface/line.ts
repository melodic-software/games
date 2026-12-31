const space = "http://www.w3.org/2000/svg";

export interface Line {
  readonly node: SVGSVGElement;
  draw(path: string): void;
}

export function line(kind: string): Line {
  const node = document.createElementNS(space, "svg");
  node.setAttribute("class", `line ${kind}`);
  const strokes = ["edge", "ink"].map((name) => {
    const path = document.createElementNS(space, "path");
    path.setAttribute("class", name);
    return path;
  });
  node.append(...strokes);
  return {
    node,
    draw(path) {
      for (const stroke of strokes) {
        stroke.setAttribute("d", path);
      }
    },
  };
}

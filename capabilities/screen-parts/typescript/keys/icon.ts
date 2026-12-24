const drawings = {
  back: "M10 3 5 8l5 5",
  down: "M4 6l4 4 4-4",
  close: "M4 4l8 8M12 4l-8 8",
  comment: "M2.5 3.5h11v7.2H8.2L5 13.4v-2.7H2.5z",
  undo: "M6 3 3 6l3 3M3.4 6H9a4 4 0 0 1 0 7.6H6",
  redo: "M10 3l3 3-3 3M12.6 6H7a4 4 0 0 0 0 7.6h3",
  reset: "M3.2 6.2A5.2 5.2 0 1 1 2.8 9M3 2.8v3.6h3.6",
  search: "M7 2.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8M10.3 10.3l3.3 3.3",
  drop: "M10.2 3.2l2.6 2.6M8.6 4.8l2.6 2.6M10 6.2 5.4 10.8 3 13l2.2-2.4L9.8 6",
  best: "M8 1.9l1.9 3.9 4.2.6-3 3 .7 4.2L8 11.6l-3.8 2 .7-4.2-3-3 4.2-.6z",
  usable: "M8 2.4a5.6 5.6 0 1 0 0 11.2A5.6 5.6 0 0 0 8 2.4M8 2.4v11.2",
  no: "M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4",
  move: "M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6 2 8l2 2M12 6l2 2-2 2",
  keys: "M2 4h12v8H2zM4.6 6.6h.1M7.3 6.6h.1M10 6.6h.1M5.4 9.6h5.2",
  spot: "M8 1.8v3.4M8 10.8v3.4M1.8 8h3.4M10.8 8h3.4M8 4.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8",
  play: "M5 3v10l8-5z",
  still: "M5.4 3.2v9.6M10.6 3.2v9.6",
  sliders: "M2 5h12M2 11h12M5.5 2.8v4.4M10.5 8.8v4.4",
} as const;

export type IconName = keyof typeof drawings;

export function icon(name: IconName): SVGSVGElement {
  const space = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(space, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", `icon icon-${name}`);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(space, "path");
  path.setAttribute("d", drawings[name]);
  svg.append(path);
  return svg;
}

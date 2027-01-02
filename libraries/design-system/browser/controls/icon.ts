const drawings = {
  back: "M10.5 3 5.5 8l5 5",
  down: "M4 6l4 4 4-4",
  close: "M4 4l8 8M12 4l-8 8",
  comment: "M2.5 3.05h11v7.2H8.2L5 12.95v-2.7H2.5z",
  undo: "M6.62 2.7 3.62 5.7l3 3M4.02 5.7H9.62a4 4 0 0 1 0 7.6H6.62",
  redo: "M9.38 2.7l3 3-3 3M11.98 5.7H6.38a4 4 0 0 0 0 7.6h3",
  reset: "M3.2 6.05A5.2 5.2 0 1 1 2.8 8.85M3 2.65v3.6h3.6",
  search: "M6.9 2.5a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8M10.2 10.2l3.3 3.3",
  drop: "M10.3 3.2l2.6 2.6M8.7 4.8l2.6 2.6M10.1 6.2 5.5 10.8 3.1 13l2.2-2.4L9.9 6",
  best: "M8 2.15l1.9 3.9 4.2.6-3 3 .7 4.2L8 11.85l-3.8 2 .7-4.2-3-3 4.2-.6z",
  usable: "M8 2.4a5.6 5.6 0 1 0 0 11.2A5.6 5.6 0 0 0 8 2.4M8 2.4v11.2",
  no: "M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4",
  move: "M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6 2 8l2 2M12 6l2 2-2 2",
  keys: "M2 4h12v8H2zM4.6 6.6h.1M7.3 6.6h.1M10 6.6h.1M5.4 9.6h5.2",
  spot: "M8 1.8v3.4M8 10.8v3.4M1.8 8h3.4M10.8 8h3.4M8 4.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8",
  play: "M4 3v10l8-5z",
  still: "M5.4 3.2v9.6M10.6 3.2v9.6",
  sliders: "M2 5h12M2 11h12M5.5 2.8v4.4M10.5 8.8v4.4",
  clip: "M13.1 7.65l-5 5a3 3 0 0 1-4.3-4.3l5.6-5.5a2 2 0 0 1 2.8 2.8l-5.4 5.4a1 1 0 0 1-1.4-1.4l4.7-4.7",
  bell: "M4 10.35V6.65a4 4 0 0 1 8 0V10.35l1.2 1.2H2.8zM6.7 13.35h2.6",
  menu: "M2.7 4.3h10.7M2.7 8h10.7M2.7 11.7h10.7",
  day: "M2.7 4.2h10.7v9.3H2.7zM2.7 7.2h10.7M5.3 2.5v2.7M10.7 2.5v2.7",
  list: "M5.85 4h7.3M5.85 8h7.3M5.85 12h7.3M2.85 4h.1M2.85 8h.1M2.85 12h.1",
  help: "M8 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12M6.3 6.3a1.7 1.7 0 1 1 2.6 1.5c-.6 .3-.9 .7-.9 1.3M8 11.2v.1",
  sound: "M2.7 6.3v3.3h2.3L8 12.3v-8.7L5 6.3zM10 6a2.8 2.8 0 0 1 0 4M11.7 4.3a5.3 5.3 0 0 1 0 7.3",
  leave: "M8.8 2.7H2.8v10.7h6M6.2 8h7M10.8 5.7l2.3 2.3-2.3 2.3",
  people:
    "M6 2.8a2.3 2.3 0 1 0 0 4.7 2.3 2.3 0 0 0 0-4.7M1.7 13.1c0-2.7 1.7-4 4.3-4s4.3 1.3 4.3 4M10.3 3a2.3 2.3 0 0 1 0 4.3M12 9.5c1.5 .5 2.3 1.7 2.3 3.7",
  person: "M8 2.52a2.7 2.7 0 1 0 0 5.3 2.7 2.7 0 0 0 0-5.3M3 13.52c0-2.7 2-4 5-4s5 1.3 5 4",
  computer: "M3.3 5.65h9.3v7.3H3.3zM8 3.05v2.7M6.1 8.65v1M9.9 8.65v1M1.7 8.35v2M14.3 8.35v2",
  versions: "M8 2.3a5.7 5.7 0 1 0 0 11.4 5.7 5.7 0 0 0 0-11.4M8 5V8l2.1 1.3",
  pin: "M5.7 2.3h4.7M6.5 2.3v4L4.3 9h7.3L9.5 6.3v-4M8 9v4.7",
  mouseLeft:
    "M8 1.8a3.8 3.8 0 0 1 3.8 3.8v4.8a3.8 3.8 0 0 1-7.6 0V5.6A3.8 3.8 0 0 1 8 1.8M4.2 6.6h7.6M8 1.8v4.8M4.9 5.2 7 3.1M5.9 6.2 7.3 4.8",
  mouseRight:
    "M8 1.8a3.8 3.8 0 0 1 3.8 3.8v4.8a3.8 3.8 0 0 1-7.6 0V5.6A3.8 3.8 0 0 1 8 1.8M4.2 6.6h7.6M8 1.8v4.8M11.1 5.2 9 3.1M10.1 6.2 8.7 4.8",
} as const;

export type IconName = keyof typeof drawings;
export const iconNames = Object.keys(drawings) as IconName[];
/** A drawing that only one page has: lines in a square of 16 by 16. */
export interface OwnIcon {
  readonly name: string;
  readonly lines: string;
}

export function icon(picture: IconName | OwnIcon): SVGSVGElement {
  const { name, lines } =
    typeof picture === "string" ? { name: picture, lines: drawings[picture] } : picture;
  const space = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(space, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", `icon icon-${name}`);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(space, "path");
  path.setAttribute("d", lines);
  svg.append(path);
  return svg;
}

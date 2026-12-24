const outline = "M12 20.5 3.7 12a5.3 5.3 0 0 1 7.6-7.4l.7.7.7-.7a5.3 5.3 0 0 1 7.6 7.4Z";

export function heart(): SVGSVGElement {
  const space = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(space, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "heart");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(space, "path");
  path.setAttribute("d", outline);
  svg.append(path);
  return svg;
}

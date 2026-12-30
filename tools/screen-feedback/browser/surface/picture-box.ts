import type { Size } from "../../core/shapes.ts";

function sizeOf(element: Element): Size | undefined {
  if (element instanceof HTMLImageElement) {
    return { width: element.naturalWidth, height: element.naturalHeight };
  }
  if (element instanceof HTMLVideoElement) {
    return { width: element.videoWidth, height: element.videoHeight };
  }
  return element instanceof HTMLCanvasElement ? element : undefined;
}

function shownSize({ width, height }: Size, room: Size, fit: string): Size {
  const [across, down] = [room.width / width, room.height / height];
  const scales: Readonly<Record<string, number>> = {
    contain: Math.min(across, down),
    cover: Math.max(across, down),
    none: 1,
    "scale-down": Math.min(1, across, down),
  };
  const scale = scales[fit];
  return scale === undefined ? room : { width: width * scale, height: height * scale };
}

const placed = (position: string, left: number): number =>
  position.endsWith("%")
    ? (left * Number.parseFloat(position)) / 100
    : Number.parseFloat(position) || 0;

/** Where the picture itself is. A picture can be larger or smaller than the element that shows it. */
export function pictureBox(element: Element): DOMRect {
  const box = element.getBoundingClientRect();
  const size = sizeOf(element);
  if (!size?.width || !size.height || !(element instanceof HTMLElement) || !element.offsetWidth) {
    return box;
  }
  const style = getComputedStyle(element);
  const pixels = (name: string): number => Number.parseFloat(style.getPropertyValue(name)) || 0;
  const [left, top] = [
    element.clientLeft + pixels("padding-left"),
    element.clientTop + pixels("padding-top"),
  ];
  const room = {
    width: element.clientWidth - pixels("padding-left") - pixels("padding-right"),
    height: element.clientHeight - pixels("padding-top") - pixels("padding-bottom"),
  };
  const shown = shownSize(size, room, style.objectFit);
  const [across = "50%", down = "50%"] = style.objectPosition.split(" ");
  // Why: the page can scale the element, and the numbers of its style do not know that.
  const scale = box.width / element.offsetWidth;
  return new DOMRect(
    box.x + scale * (left + placed(across, room.width - shown.width)),
    box.y + scale * (top + placed(down, room.height - shown.height)),
    scale * shown.width,
    scale * shown.height,
  );
}

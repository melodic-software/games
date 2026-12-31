import { type Box, distance, type Point, type Size } from "./shapes.ts";

export const corners = ["bottom-right", "bottom-left", "top-right", "top-left"] as const;
export const sides = ["left", "right", "bottom"] as const;
export type Corner = (typeof corners)[number];
export type Side = (typeof sides)[number];
export type DockedPlace = Corner | Side | "mark";
export type Place = DockedPlace | "loose";

export interface Kept extends Point, Size {
  readonly place: Place;
  readonly lastPlace: DockedPlace;
  readonly sideWidth: number;
  readonly bottomHeight: number;
  readonly sheetHeight: number;
  readonly isFolded: boolean;
}
export interface Shown {
  readonly leastInTextSizes: Size;
  readonly contentHeight: number;
  readonly isAside: boolean;
  readonly isFitted: boolean;
  readonly isSheet: boolean;
  readonly markPoint?: Point;
}
export interface Room {
  readonly whole: Box;
  readonly free: Box;
  readonly textSize: number;
}
export interface RoomTaken extends Box {
  readonly side: Side;
}
export type NamesByTakenPlace = ReadonlyMap<DockedPlace, string>;
export interface Moving {
  readonly hand: Point;
  readonly box: Box;
  readonly home?: Box;
  readonly areSidesAllowed: boolean;
}
interface LooseLanding extends Point {
  readonly place: "loose";
  readonly takenBy?: string;
}
export type Landing = { readonly place: "home" } | { readonly place: DockedPlace } | LooseLanding;

const gap = 12;
const mostSideShare = 0.7;
const mostBottomShare = 0.85;
const mostBottomTextSizes = 26;
const dragPixels = 4;
const dragPixelsAtSide = 24;
const edgePixels = 28;
const cornerPixels = 56;
const edgeEndPixels = 130;
const edgeEndShare = 0.25;
const loosenedPixels = 48;
const contentHeightPixels = 2;
const sheetFoldShare = 0.8;
const sheetUnfoldPixels = 12;
const leastKeptTextSizes = 0.1;

const between = (least: number, value: number, most: number): number =>
  Math.min(Math.max(value, least), most);
const isSide = (place: Place): place is Side => sides.some((side) => side === place);
const isCorner = (place: Place): place is Corner => corners.some((corner) => corner === place);
const isLow = (kept: Kept, shown: Shown): boolean => kept.isFolded || shown.isAside;
const inRoom = ({ x, y }: Point, { whole }: Room): Point => ({
  x: x - whole.x,
  y: y - whole.y,
});

export function freeRoom(whole: Box, taken: readonly RoomTaken[]): Box {
  const at = (side: Side): readonly RoomTaken[] => taken.filter((one) => one.side === side);
  const left = Math.max(whole.x, ...at("left").map(({ x, width }) => x + width));
  const right = Math.min(whole.x + whole.width, ...at("right").map(({ x }) => x));
  const bottom = Math.min(whole.y + whole.height, ...at("bottom").map(({ y }) => y));
  return {
    x: left,
    y: whole.y,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - whole.y),
  };
}

function leastSize({ leastInTextSizes }: Shown, { whole, textSize }: Room, gaps: number): Size {
  return {
    width: Math.min(leastInTextSizes.width * textSize, whole.width - gaps),
    height: Math.min(leastInTextSizes.height * textSize, whole.height - gaps),
  };
}

const mostBottomHeight = ({ whole, textSize }: Room): number =>
  Math.min(whole.height, Math.max(mostBottomShare * whole.height, mostBottomTextSizes * textSize));

function sizeAtBottom(kept: Kept, shown: Shown, room: Room): Size {
  const { whole, textSize } = room;
  const wanted = (shown.isSheet ? kept.sheetHeight : kept.bottomHeight) * textSize;
  const height = isLow(kept, shown)
    ? Math.min(shown.contentHeight, whole.height)
    : between(leastSize(shown, room, 0).height, wanted, mostBottomHeight(room));
  return { width: whole.width, height };
}

function sizeAtUprightEdge(kept: Kept, shown: Shown, room: Room): Size {
  const { whole, textSize } = room;
  const width = Math.min(kept.sideWidth * textSize, mostSideShare * whole.width);
  return {
    width: Math.max(leastSize(shown, room, 0).width, width),
    height: isLow(kept, shown) ? Math.min(shown.contentHeight, whole.height) : whole.height,
  };
}

const isAsHighAsContent = (kept: Kept, shown: Shown): boolean =>
  isLow(kept, shown) || shown.isFitted || kept.height === 0;

function sizeInside(kept: Kept, shown: Shown, room: Room): Size {
  const { width, height } = isCorner(kept.place) ? room.free : room.whole;
  const least = leastSize(shown, room, 2 * gap);
  const mostHeight = Math.max(least.height, height - 2 * gap);
  return {
    width: between(least.width, kept.width * room.textSize, Math.max(least.width, width - 2 * gap)),
    height: isAsHighAsContent(kept, shown)
      ? Math.min(shown.contentHeight, mostHeight)
      : between(least.height, kept.height * room.textSize, mostHeight),
  };
}

function sizeOf(kept: Kept, shown: Shown, room: Room): Size {
  if (shown.isSheet || kept.place === "bottom") {
    return sizeAtBottom(kept, shown, room);
  }
  return isSide(kept.place) ? sizeAtUprightEdge(kept, shown, room) : sizeInside(kept, shown, room);
}

const heldInside = ({ x, y }: Point, { width, height }: Size, { whole }: Room): Point => ({
  x: between(whole.x, x, whole.x + whole.width - width),
  y: between(whole.y, y, whole.y + whole.height - height),
});

function pointInCorner(corner: Corner, size: Size, room: Room): Point {
  const { x, y, width, height } = room.free;
  const wanted = {
    x: corner.endsWith("right") ? x + width - gap - size.width : x + gap,
    y: corner.startsWith("bottom") ? y + height - gap - size.height : y + gap,
  };
  return heldInside(wanted, size, room);
}

function pointAtSide(side: Side, size: Size, { whole }: Room): Point {
  return {
    x: side === "right" ? whole.x + whole.width - size.width : whole.x,
    y: side === "bottom" ? whole.y + whole.height - size.height : whole.y,
  };
}

function pointOf(kept: Kept, size: Size, shown: Shown, room: Room): Point {
  const place = shown.isSheet ? "bottom" : kept.place;
  if (isSide(place)) {
    return pointAtSide(place, size, room);
  }
  if (isCorner(place)) {
    return pointInCorner(place, size, room);
  }
  const loose = { x: room.whole.x + kept.x, y: room.whole.y + kept.y };
  const wanted = place === "mark" ? (shown.markPoint ?? loose) : loose;
  return heldInside(wanted, size, room);
}

export function boxOf(kept: Kept, shown: Shown, room: Room): Box {
  const size = sizeOf(kept, shown, room);
  return { ...pointOf(kept, size, shown, room), ...size };
}

export function roomTaken(kept: Kept, shown: Shown, room: Room): RoomTaken | undefined {
  const { place } = kept;
  if (shown.isSheet || !isSide(place) || (isLow(kept, shown) && place !== "bottom")) {
    return undefined;
  }
  return { side: place, ...boxOf(kept, shown, room) };
}

function hasRoomBelow(kept: Kept, shown: Shown, room: Room): boolean {
  const open = sizeInside({ ...kept, isFolded: false }, { ...shown, isAside: false }, room);
  const height = Math.max(open.height, leastSize(shown, room, 2 * gap).height);
  return kept.y + height <= room.whole.height;
}

export function opensUp(kept: Kept, shown: Shown, room: Room): boolean {
  if (shown.isSheet || kept.place.startsWith("bottom")) {
    return true;
  }
  return kept.place === "loose" && !hasRoomBelow(kept, shown, room);
}

export const isDrag = (from: Point, to: Point, place: Place): boolean =>
  distance(from, to) >= (isSide(place) ? dragPixelsAtSide : dragPixels);

function placeAlongEdge(
  along: number,
  length: number,
  { start, middle, end }: { readonly start: Corner; readonly middle: Side; readonly end: Corner },
): Corner | Side {
  const reach = Math.min(edgeEndPixels, edgeEndShare * length);
  if (along <= reach) {
    return start;
  }
  return along >= length - reach ? end : middle;
}

function placeAtEdge(hand: Point, room: Room): Corner | Side | undefined {
  const { width, height } = room.whole;
  const { x, y } = inRoom(hand, room);
  if (x <= edgePixels) {
    return placeAlongEdge(y, height, {
      start: "top-left",
      middle: "left",
      end: "bottom-left",
    });
  }
  if (x >= width - edgePixels) {
    return placeAlongEdge(y, height, {
      start: "top-right",
      middle: "right",
      end: "bottom-right",
    });
  }
  return y >= height - edgePixels
    ? placeAlongEdge(x, width, {
        start: "bottom-left",
        middle: "bottom",
        end: "bottom-right",
      })
    : undefined;
}

function nearestCorner(box: Box, room: Room): Corner | undefined {
  const [nearest] = corners
    .map((corner) => ({
      corner,
      away: distance(box, pointInCorner(corner, box, room)),
    }))
    .filter(({ away }) => away <= cornerPixels)
    .sort((one, other) => one.away - other.away);
  return nearest?.corner;
}

function wantedPlace(
  { hand, box, areSidesAllowed }: Moving,
  room: Room,
): Corner | Side | undefined {
  const atEdge = placeAtEdge(hand, room);
  const isAllowed = atEdge !== undefined && (areSidesAllowed || !isSide(atEdge));
  return isAllowed ? atEdge : nearestCorner(box, room);
}

const holds = ({ x, y, width, height }: Box, point: Point): boolean =>
  point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;

export function landingOf(moving: Moving, room: Room, taken: NamesByTakenPlace): Landing {
  if (moving.home && holds(moving.home, moving.hand)) {
    return { place: "home" };
  }
  const place = wantedPlace(moving, room);
  const takenBy = place && taken.get(place);
  if (place && takenBy === undefined) {
    return { place };
  }
  return {
    place: "loose",
    ...inRoom(moving.box, room),
    ...(takenBy !== undefined && { takenBy }),
  };
}

export function afterDrop(kept: Kept, landing: Landing): Kept {
  if (landing.place === "home") {
    return kept;
  }
  if (landing.place === "loose") {
    const { place, x, y } = landing;
    return {
      ...kept,
      place,
      x,
      y,
      lastPlace: kept.place === "loose" ? kept.lastPlace : kept.place,
    };
  }
  const { place } = landing;
  return {
    ...kept,
    place,
    lastPlace: place,
    isFolded: kept.isFolded && !isSide(place),
  };
}

export const previewOf = (
  landing: Landing,
  kept: Kept,
  shown: Shown,
  room: Room,
): Box | undefined =>
  landing.place === "loose" ? undefined : boxOf(afterDrop(kept, landing), shown, room);

function towardMiddle(box: Box, { whole }: Room): Point {
  const across = whole.x + whole.width / 2 - (box.x + box.width / 2);
  const down = whole.y + whole.height / 2 - (box.y + box.height / 2);
  const share = loosenedPixels / Math.max(loosenedPixels, Math.hypot(across, down));
  return { x: box.x + share * across, y: box.y + share * down };
}

export function afterGoingTo(place: Place, kept: Kept, shown: Shown, room: Room): Kept {
  if (place !== "loose") {
    return afterDrop(kept, { place });
  }
  if (kept.place === "loose") {
    return kept;
  }
  const wasLoose = kept.x !== 0 || kept.y !== 0;
  const { x, y } = wasLoose ? kept : inRoom(towardMiddle(boxOf(kept, shown, room), room), room);
  return afterDrop(kept, { place, x, y });
}

export function afterDoubleClick(
  kept: Kept,
  shown: Shown,
  room: Room,
  taken: NamesByTakenPlace,
): Kept {
  if (kept.place !== "loose") {
    return afterGoingTo("loose", kept, shown, room);
  }
  const free = [kept.lastPlace, ...corners].find((place) => !taken.has(place));
  return free ? afterDrop(kept, { place: free }) : kept;
}

const inTextSizes = (pixels: number, { textSize }: Room): number =>
  Math.max(leastKeptTextSizes, Math.round((10 * pixels) / textSize) / 10);

function sheetAfterResize(kept: Kept, height: number, shown: Shown, room: Room): Kept {
  const wasLow = isLow(kept, shown);
  if (wasLow && height - boxOf(kept, shown, room).height <= sheetUnfoldPixels) {
    return kept;
  }
  if (height < sheetFoldShare * leastSize(shown, room, 0).height) {
    return { ...kept, isFolded: !wasLow };
  }
  return { ...kept, isFolded: false, sheetHeight: inTextSizes(height, room) };
}

export function afterResize(kept: Kept, resized: Box, shown: Shown, room: Room): Kept {
  if (shown.isSheet) {
    return sheetAfterResize(kept, resized.height, shown, room);
  }
  const moved = Math.abs(resized.height - boxOf(kept, shown, room).height);
  const height = inTextSizes(resized.height, room);
  if (kept.place === "bottom") {
    const staysLow = isLow(kept, shown) && moved < contentHeightPixels;
    return staysLow ? kept : { ...kept, bottomHeight: height };
  }
  const width = inTextSizes(resized.width, room);
  if (isSide(kept.place)) {
    return { ...kept, sideWidth: width };
  }
  const staysAsContent = isAsHighAsContent(kept, shown) && moved < contentHeightPixels;
  return {
    ...kept,
    ...(kept.place === "loose" && inRoom(resized, room)),
    width,
    height: staysAsContent ? kept.height : height,
  };
}

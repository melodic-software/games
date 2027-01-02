import { clamp } from "../scale.ts";

/** Pixels in the window. */
export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}
export interface PointInWindow {
  readonly x: number;
  readonly y: number;
}
interface Card {
  readonly width: number;
  readonly height: number;
}
export interface Surroundings {
  /** What the card is about, then everything else that is better left in view. */
  readonly things: readonly [Box, ...Box[]];
  /** Where a card may stand. Keys and bars are outside of it. */
  readonly room: Box;
  readonly gap: number;
  /** What a hand takes other windows by. Each keeps a free end, even where that hides more. */
  readonly grips?: readonly Box[];
  /** What the card gets smaller for. The first comes first: where it cannot stay clear, nothing changes. */
  readonly clear?: readonly Box[];
  /** Keys of others. They stay in reach also where what they belong to cannot stay clear. */
  readonly keys?: readonly Box[];
  /** The card gets smaller to leave them clear, but not smaller than this. */
  readonly least?: Card;
}
interface Placed extends Card {
  readonly left: number;
  readonly top: number;
  readonly hidden: number;
}
interface Found extends Placed {
  readonly lost: number;
  readonly cost: number;
}

interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly gap: number;
}

const firstMatters = 4;
const freeEnd = 44;

const shared = (from: number, to: number, [start, end]: readonly [number, number]): number =>
  Math.max(0, Math.min(to, end) - Math.max(from, start));

const fitIn = (at: number, size: number, { from, to, gap }: Stretch): number =>
  clamp(at, from + gap, Math.max(from + gap, to - size - gap));

const areaOf = ({ left, right, top, bottom }: Box): number =>
  Math.max(1, (right - left) * (bottom - top));

function hiddenOf({ left, right, top, bottom }: Box, card: Box): number {
  return (
    shared(card.left, card.right, [left, right]) * shared(card.top, card.bottom, [top, bottom])
  );
}

const freeEndOf = ({ left, right }: Box): number => Math.min(freeEnd, right - left);
function isHeld(grip: Box, card: Box): boolean {
  const isApart = shared(card.top, card.bottom, [grip.top, grip.bottom]) === 0;
  return isApart || Math.max(card.left - grip.left, grip.right - card.right) >= freeEndOf(grip);
}

export function windowBox(): Box {
  const isWithoutDoctype = document.compatMode === "BackCompat";
  const withoutScrollbars = isWithoutDoctype ? document.body : document.documentElement;
  const { clientWidth: right, clientHeight: bottom } = withoutScrollbars;
  return { left: 0, top: 0, right, bottom };
}

const contains = (one: Box, other: Box): boolean =>
  one.left <= other.left &&
  one.right >= other.right &&
  one.top <= other.top &&
  one.bottom >= other.bottom;

function largestRoomsWithout(rooms: readonly Box[], thing: Box, least: Card): readonly Box[] {
  const parts = rooms.flatMap((room) =>
    hiddenOf(room, thing) === 0
      ? [room]
      : [
          { ...room, right: thing.left },
          { ...room, left: thing.right },
          { ...room, bottom: thing.top },
          { ...room, top: thing.bottom },
        ],
  );
  const large = parts.filter(
    ({ left, right, top, bottom }) => right - left >= least.width && bottom - top >= least.height,
  );
  return large.filter(
    (one, at) =>
      !large.some(
        (other, place) =>
          place !== at && contains(other, one) && (place < at || !contains(one, other)),
      ),
  );
}

/** Where a card hides as little as possible, and stands near what it is about. */
export function besidePlace(card: Card, around: Surroundings): Placed {
  const { clear = [], keys = [], least = card, room, gap } = around;
  const usual = placeIn(card, around);
  const isClearOf = (things: readonly Box[]): boolean =>
    things.every((thing) => hiddenOf(thing, boxOf(usual)) === 0);
  if (isClearOf([...keys, ...clear])) {
    return usual;
  }
  const leastRoom = {
    width: Math.min(least.width, card.width) + 2 * gap,
    height: Math.min(least.height, card.height) + 2 * gap,
  };
  const roomsBeside = (things: readonly Box[], rooms: readonly Box[]): readonly Box[] =>
    things.reduce((all, thing) => {
      const without = largestRoomsWithout(all, thing, leastRoom);
      return without.length > 0 ? without : all;
    }, rooms);
  const besideKeys = roomsBeside(keys, [room]);
  const [first, ...others] = clear;
  const besideFirst = first ? largestRoomsWithout(besideKeys, first, leastRoom) : [];
  if (besideFirst.length === 0 && isClearOf(keys)) {
    return usual;
  }
  const rooms = besideFirst.length === 0 ? besideKeys : roomsBeside(others, besideFirst);
  const costOf = ({ width, height, cost }: Found): number =>
    cost + card.width * card.height - width * height;
  return rooms
    .map((one) => {
      const width = Math.min(card.width, one.right - one.left - 2 * gap);
      const height = Math.min(card.height, one.bottom - one.top - 2 * gap);
      return placeIn({ width, height }, { ...around, room: one });
    })
    .reduce((best, one) => ((one.lost - best.lost || costOf(one) - costOf(best)) < 0 ? one : best));
}
const boxOf = ({ left, top, width, height }: Placed): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

function placeIn({ width, height }: Card, { things, room, gap, grips = [] }: Surroundings): Found {
  const [first] = things;
  const inside = (left: number, top: number): Box => {
    const x = fitIn(left, width, { from: room.left, to: room.right, gap });
    const y = fitIn(top, height, { from: room.top, to: room.bottom, gap });
    return { left: x, right: x + width, top: y, bottom: y + height };
  };
  const sides = things.flatMap(({ left, right }) => [right + gap, left - gap - width]);
  const heights = [(first.top + first.bottom - height) / 2, room.top, room.bottom];
  const ends = grips.flatMap((grip) => [
    grip.left + freeEndOf(grip),
    grip.right - freeEndOf(grip) - width,
  ]);
  const places = [...sides, ...ends, room.left, room.right].flatMap((left) =>
    heights.map((top) => inside(left, top)),
  );
  const coveredBy = (card: Box): number =>
    things.reduce((sum, thing) => sum + hiddenOf(thing, card), 0);
  const cost = (card: Box): number => {
    const across = Math.abs(card.left + card.right - first.left - first.right) / 2;
    const down = Math.abs(card.top + card.bottom - first.top - first.bottom) / 2;
    return coveredBy(card) + hiddenOf(first, card) * (firstMatters - 1) + across + down;
  };
  const lost = (card: Box): number => grips.filter((grip) => !isHeld(grip, card)).length;
  const isBetter = (card: Box, least: Box): boolean =>
    (lost(card) - lost(least) || cost(card) - cost(least)) < 0;
  const cheapest = (cards: readonly Box[]): Box =>
    cards.reduce((least, card) => (isBetter(card, least) ? card : least));
  const beside = cheapest(places);
  const middle = (first.left + first.right - width) / 2;
  const inItsColumn = things.flatMap(({ top, bottom }) => [
    inside(middle, bottom + gap),
    inside(middle, top - gap - height),
  ]);
  const isAtItsSide = shared(beside.top, beside.bottom, [first.top, first.bottom]) > 0;
  const isFree = coveredBy(beside) === 0;
  const best = isFree && isAtItsSide ? beside : cheapest([beside, ...inItsColumn]);
  return {
    left: best.left,
    top: best.top,
    width,
    height,
    lost: lost(best),
    cost: cost(best),
    hidden: Math.max(...things.map((thing) => hiddenOf(thing, best) / areaOf(thing))),
  };
}

/** Puts a card beside a thing, and says how much it still hides. */
export function placeBeside(node: HTMLElement, around: Surroundings): number {
  const { room, gap } = around;
  const { style } = node;
  const scrolled = [node, ...node.querySelectorAll("*")]
    .filter(({ scrollTop }) => scrollTop !== 0)
    .map((one) => [one, one.scrollTop] as const);
  style.maxWidth = "";
  style.maxHeight = `${room.bottom - room.top - 2 * gap}px`;
  const sizeNow = (): Card => ({ width: node.offsetWidth, height: node.offsetHeight });
  const whole = sizeNow();
  let card = whole;
  let placed = besidePlace(card, around);
  if (placed.width < whole.width) {
    style.maxWidth = `${Math.floor(placed.width)}px`;
    card = sizeNow();
    placed = besidePlace(card, around);
  }
  const { left, top, width, height, hidden } = placed;
  style.left = `${Math.round(left)}px`;
  style.top = `${Math.round(top)}px`;
  if (width < card.width) {
    style.maxWidth = `${Math.floor(width)}px`;
  }
  if (width < card.width || height < card.height) {
    style.maxHeight = `${Math.floor(height)}px`;
  }
  for (const [one, scrollTop] of scrolled) {
    one.scrollTop = scrollTop;
  }
  return hidden;
}

/** A card that grew stays on its side of the thing, and moves up only as far as it must. */
export function keepInside(node: HTMLElement, { room, gap }: Omit<Surroundings, "things">): void {
  const stretch = { from: room.top, to: room.bottom, gap };
  node.style.top = `${Math.round(fitIn(node.offsetTop, node.offsetHeight, stretch))}px`;
}

export function placeBesideRow(node: HTMLElement, row: HTMLElement, list: HTMLElement): void {
  sizeWithAllRoom(node);
  const { left, right, top, bottom } = list.getBoundingClientRect();
  const ofRow = row.getBoundingClientRect();
  const room = windowBox();
  const size = { width: node.offsetWidth, height: node.offsetHeight };
  const apart = size.width + pixelsFromTheKey + pixelsFromTheEdge;
  const isAtRight = room.right - right >= apart;
  const isAside = isAtRight || left >= apart;
  const isBelow = room.bottom - bottom >= size.height + pixelsFromTheKey + pixelsFromTheEdge;
  const beside = isAtRight ? right + pixelsFromTheKey : left - pixelsFromTheKey - size.width;
  const outside = isBelow ? bottom + pixelsFromTheKey : top - pixelsFromTheKey - size.height;
  const inWindow = { from: 0, gap: pixelsFromTheEdge };
  node.style.left = `${fitIn(isAside ? beside : left, size.width, { ...inWindow, to: room.right })}px`;
  node.style.top = `${fitIn(isAside ? ofRow.top : outside, size.height, { ...inWindow, to: room.bottom })}px`;
}

interface BesideKey {
  readonly firstRow?: HTMLElement | undefined;
  readonly isCentered?: boolean;
  readonly isWhole?: boolean;
}
const pixelsFromTheKey = 6;
const pixelsFromTheEdge = 8;
const shareOfTheWindow = 0.6;

function sizeWithAllRoom(node: HTMLElement): DOMRect {
  const { style } = node;
  Object.assign(style, { left: "0px", top: "0px", minWidth: "", maxWidth: "", maxHeight: "" });
  return node.getBoundingClientRect();
}

type Side = "below" | "above" | "left" | "right";
type Rooms = Readonly<Record<Side, number>>;

function roomsAround({ left, right, top, bottom }: DOMRect): Rooms {
  const room = windowBox();
  const apart = pixelsFromTheKey + pixelsFromTheEdge;
  return {
    below: room.bottom - bottom - apart,
    above: top - apart,
    left: left - apart,
    right: room.right - right - apart,
  };
}
function sideFor(
  { below, above, left, right }: Rooms,
  { whole, least, isWhole }: { whole: Card; least: number; isWhole: boolean },
): Side {
  const [most, widest] = [Math.max(below, above), Math.max(left, right)];
  const isOnlyWholeAside = isWhole && most < whole.height && widest >= whole.width;
  if (isOnlyWholeAside) {
    return right >= whole.width ? "right" : "left";
  }
  if (most < least && widest >= least) {
    return right >= left ? "right" : "left";
  }
  return whole.height <= below || below >= above ? "below" : "above";
}

export function placeBesideButton(
  node: HTMLElement,
  beside: Pick<Element, "getBoundingClientRect">,
  { firstRow, isCentered = false, isWhole = false }: BesideKey,
): void {
  const { right: windowWidth, bottom: windowHeight } = windowBox();
  const key = beside.getBoundingClientRect();
  const whole = sizeWithAllRoom(node);
  const row = firstRow?.getBoundingClientRect();
  const least = row ? Math.min(whole.height, row.top - whole.top + 1.5 * row.height) : whole.height;
  const rooms = roomsAround(key);
  const side = sideFor(rooms, { whole, least, isWhole });
  const isAside = side === "left" || side === "right";
  const room = isAside ? windowHeight - 2 * pixelsFromTheEdge : rooms[side];
  if (isAside) {
    const widest = Math.max(rooms.left, rooms.right);
    node.style.minWidth = "0";
    node.style.maxWidth = `${Math.min(Math.ceil(whole.width), widest)}px`;
  }
  if (firstRow) {
    const highest = isAside || isWhole ? room : Math.max(shareOfTheWindow * windowHeight, least);
    node.style.maxHeight = `${Math.min(room, highest)}px`;
  }
  const { width, height } = node.getBoundingClientRect();
  const across = isCentered ? (key.left + key.right - width) / 2 : key.left;
  const { x, y } = {
    below: { x: across, y: key.bottom + pixelsFromTheKey },
    above: { x: across, y: key.top - pixelsFromTheKey - height },
    left: { x: key.left - pixelsFromTheKey - width, y: key.top },
    right: { x: key.right + pixelsFromTheKey, y: key.top },
  }[side];
  const inWindow = { from: 0, gap: pixelsFromTheEdge };
  node.style.left = `${fitIn(x, width, { ...inWindow, to: windowWidth })}px`;
  node.style.top = `${fitIn(y, height, { ...inWindow, to: windowHeight })}px`;
}

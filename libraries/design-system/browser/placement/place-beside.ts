import { clamp } from "../scale.ts";

/** Pixels in the window. */
export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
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
}
interface Placed {
  readonly left: number;
  readonly top: number;
  readonly hidden: number;
  readonly foot?: number;
}

interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly gap: number;
}

const firstMatters = 4;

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

export const windowBox = (): Box => ({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });

/** Where a card hides as little as possible, and stands near what it is about. */
export function besidePlace({ width, height }: Card, { things, room, gap }: Surroundings): Placed {
  const [first] = things;
  const inside = (left: number, top: number): Box => {
    const x = fitIn(left, width, { from: room.left, to: room.right, gap });
    const y = fitIn(top, height, { from: room.top, to: room.bottom, gap });
    return { left: x, right: x + width, top: y, bottom: y + height };
  };
  const sides = things.flatMap(({ left, right }) => [right + gap, left - gap - width]);
  const heights = [(first.top + first.bottom - height) / 2, room.top, room.bottom];
  const places = [...sides, room.left, room.right].flatMap((left) =>
    heights.map((top) => inside(left, top)),
  );
  const coveredBy = (card: Box): number =>
    things.reduce((sum, thing) => sum + hiddenOf(thing, card), 0);
  const cost = (card: Box): number => {
    const across = Math.abs(card.left + card.right - first.left - first.right) / 2;
    const down = Math.abs(card.top + card.bottom - first.top - first.bottom) / 2;
    return coveredBy(card) + hiddenOf(first, card) * (firstMatters - 1) + across + down;
  };
  const cheapest = (cards: readonly Box[]): Box =>
    cards.reduce((least, card) => (cost(card) < cost(least) ? card : least));
  const beside = cheapest(places);
  const middle = (first.left + first.right - width) / 2;
  const below = inside(middle, first.bottom + gap);
  const above = inside(middle, first.top - gap - height);
  // Why: in a narrow window no side has room, and the edges may be taken. A free place beside stays the first choice.
  const best = coveredBy(beside) === 0 ? beside : cheapest([beside, below, above]);
  return {
    left: best.left,
    top: best.top,
    hidden: Math.max(...things.map((thing) => hiddenOf(thing, best) / areaOf(thing))),
    ...(best === above && { foot: first.top - gap }),
  };
}

const footOf = new WeakMap<HTMLElement, number | undefined>();

/** Puts a card beside a thing, and says how much it still hides. */
export function placeBeside(node: HTMLElement, around: Surroundings): number {
  const { room, gap } = around;
  node.style.maxHeight = `${room.bottom - room.top - 2 * gap}px`;
  const card = { width: node.offsetWidth, height: node.offsetHeight };
  const { left, top, hidden, foot } = besidePlace(card, around);
  footOf.set(node, foot);
  node.style.left = `${Math.round(left)}px`;
  node.style.top = `${Math.round(top)}px`;
  return hidden;
}

/** A card that grew stays on its side: one above its thing grows up, others move up only if they must. */
export function keepInside(node: HTMLElement, { room, gap }: Omit<Surroundings, "things">): void {
  const stretch = { from: room.top, to: room.bottom, gap };
  const foot = footOf.get(node);
  const top = foot === undefined ? node.offsetTop : foot - node.offsetHeight;
  node.style.top = `${Math.round(fitIn(top, node.offsetHeight, stretch))}px`;
}

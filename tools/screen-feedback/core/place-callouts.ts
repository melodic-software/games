import type { Box } from "./contracts.ts";
import type { Point, Size } from "./shapes.ts";

export interface CalloutToPlace {
  readonly id: string;
  /** What it points to, in pixels of the window. Undefined while the person cannot see it. */
  readonly target: Box | undefined;
  /** Undefined: the person has made it small. */
  readonly card: Size | undefined;
}
/** What a person reads or presses. A frame is a key with words: those must stay in view, its edge need not. */
export interface Content extends Box {
  readonly isFrame?: boolean;
}
interface Surroundings {
  readonly window: Size;
  readonly callouts: readonly CalloutToPlace[];
  readonly taken: readonly Box[];
  readonly content: readonly Content[];
}
type Line = readonly [Point, Point];
interface Card {
  readonly is: "card";
  readonly box: Box;
  readonly line: Line;
}
/** Away: what it points to is not in view, so it is only counted. */
export type CalloutPlace =
  Card | { readonly is: "badge"; readonly at: Point } | { readonly is: "away" };

const gap = 8;
const apart = 4;
const beside = 32;
const longestLine = 280;
const fromCorner = 16;
export const badgeSize = 24;

const rightOf = ({ x, width }: Box): number => x + width;
const bottomOf = ({ y, height }: Box): number => y + height;
const middleOf = ({ y, height }: Box): number => y + height / 2;
const within = (value: number, least: number, most: number): number =>
  Math.max(least, Math.min(value, most));

export const isTouching = (one: Box, other: Box, room = 0): boolean =>
  one.x < rightOf(other) + room &&
  other.x < rightOf(one) + room &&
  one.y < bottomOf(other) + room &&
  other.y < bottomOf(one) + room;
const sharedBy = (one: Box, other: Box): number =>
  Math.max(0, Math.min(rightOf(one), rightOf(other)) - Math.max(one.x, other.x)) *
  Math.max(0, Math.min(bottomOf(one), bottomOf(other)) - Math.max(one.y, other.y));
// Why: a straight stroke has no area of its own, and is drawn over something all the same.
const withArea = (box: Box): Box => ({
  x: box.x,
  y: box.y,
  width: Math.max(box.width, 1),
  height: Math.max(box.height, 1),
});
/** More than half of one of them lies on the other. A mark that only reaches a callout does not mean it. */
export function isClearlyOver(one: Box, other: Box): boolean {
  const [a, b] = [withArea(one), withArea(other)];
  return sharedBy(a, b) > Math.min(a.width * a.height, b.width * b.height) / 2;
}
const isAround = (outer: Box, inner: Box): boolean =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  rightOf(outer) >= rightOf(inner) &&
  bottomOf(outer) >= bottomOf(inner);

const sideOfLine = (from: Point, to: Point, { x, y }: Point): number =>
  Math.sign((to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x));
const boxOf = ([one, other]: Line): Box => ({
  x: Math.min(one.x, other.x),
  y: Math.min(one.y, other.y),
  width: Math.abs(one.x - other.x),
  height: Math.abs(one.y - other.y),
});
export function areCrossing(one: Line, other: Line): boolean {
  const [[a, b], [c, d]] = [one, other];
  return (
    isTouching(boxOf(one), boxOf(other), 0.01) &&
    sideOfLine(a, b, c) * sideOfLine(a, b, d) <= 0 &&
    sideOfLine(c, d, a) * sideOfLine(c, d, b) <= 0
  );
}
export function isLineOver(line: Line, box: Box): boolean {
  if (!isTouching(boxOf(line), box, 0.01)) {
    return false;
  }
  const [left, top, right, bottom] = [box.x, box.y, rightOf(box), bottomOf(box)];
  const isInside = ({ x, y }: Point): boolean => x > left && x < right && y > top && y < bottom;
  const corner = (x: number, y: number): Point => ({ x, y });
  // Why: a line that ends outside crosses a box only when it crosses one of these.
  const diagonals: readonly Line[] = [
    [corner(left, top), corner(right, bottom)],
    [corner(right, top), corner(left, bottom)],
  ];
  return line.some(isInside) || diagonals.some((one) => areCrossing(line, one));
}

function lineTo(target: Box, card: Box): Line {
  const isRight = card.x > target.x;
  const y = within(middleOf(target), card.y + fromCorner, bottomOf(card) - fromCorner);
  return [
    { x: isRight ? card.x : rightOf(card), y },
    {
      x: isRight ? rightOf(target) + apart : target.x - apart,
      y: within(y, target.y, bottomOf(target)),
    },
  ];
}
const lengthOf = ([from, to]: Line): number => Math.hypot(from.x - to.x, from.y - to.y);

interface Visible extends CalloutToPlace {
  readonly target: Box;
}
interface Large extends Visible {
  readonly card: Size;
}
interface InWindow extends Surroundings {
  readonly callouts: readonly Visible[];
}
type Side = "left" | "right";
interface OnSide extends Card {
  readonly id: string;
  readonly side: Side;
}
interface Column {
  readonly side: Side;
  readonly x: number;
}

function columnsFor({ target, card }: Large, { width }: Size): Column[] {
  const [least, most] = [gap, width - gap - card.width];
  const right = [rightOf(target) + beside, most].filter(
    (x) => x >= rightOf(target) + gap && x <= most,
  );
  const left = [target.x - beside - card.width, least].filter(
    (x) => x >= least && x + card.width <= target.x - gap,
  );
  return [
    ...right.map((x): Column => ({ side: "right", x })),
    ...left.map((x): Column => ({ side: "left", x })),
  ];
}

function nearestFreeCard(
  callout: Large,
  cards: readonly OnSide[],
  around: InWindow,
): OnSide | undefined {
  const { id, target, card } = callout;
  const { window, callouts, taken, content } = around;
  const inTheWay = [...taken, ...content, ...callouts.map((one) => one.target)].filter(
    (one) => !isAround(one, target),
  );
  const underLine = inTheWay.filter((one) => !isAround(target, one));
  const last = window.height - gap - card.height;
  const nextOn = (side: Side): number =>
    Math.max(
      gap,
      ...cards.filter((one) => one.side === side).map(({ box }) => bottomOf(box) + gap),
    );

  function topsIn({ side, x }: Column): number[] {
    const column = { x, y: 0, width: card.width, height: window.height };
    const next = nextOn(side);
    const below = [...inTheWay, ...cards.map(({ box }) => box)]
      .filter((one) => isTouching(one, column, apart))
      .map((one) => bottomOf(one) + gap);
    const nearest = within(middleOf(target) - card.height / 2, next, last);
    return [nearest, next, ...below].filter((top) => top >= next && top <= last);
  }
  const isFree = ({ box, line }: OnSide): boolean =>
    lengthOf(line) <= longestLine &&
    !inTheWay.some((one) => isTouching(box, one, apart)) &&
    !underLine.some((one) => isLineOver(line, one)) &&
    !cards.some(
      (one) =>
        isTouching(box, one.box, apart) ||
        isLineOver(line, one.box) ||
        isLineOver(one.line, box) ||
        areCrossing(line, one.line),
    );
  return columnsFor(callout, window)
    .flatMap((column) =>
      topsIn(column).map((y): OnSide => {
        const box = { x: column.x, y, ...card };
        return { is: "card", id, side: column.side, box, line: lineTo(target, box) };
      }),
    )
    .toSorted((one, other) => lengthOf(one.line) - lengthOf(other.line))
    .find(isFree);
}

function cardsFromTop(around: InWindow): OnSide[] {
  const cards: OnSide[] = [];
  // Invariant: the cards of a side stand in the order of what they point to.
  for (const callout of around.callouts) {
    const { card } = callout;
    const placed = card && nearestFreeCard({ ...callout, card }, cards, around);
    if (placed) {
      cards.push(placed);
    }
  }
  return cards;
}

function cardsFromBottom({ window, callouts, taken, content }: InWindow): OnSide[] {
  const flipPoint = ({ x, y }: Point): Point => ({ x, y: window.height - y });
  // Why: a box that the browser made has nothing of its own to spread.
  const flip = ({ x, y, width, height }: Box): Box => ({
    x,
    y: window.height - y - height,
    width,
    height,
  });
  const flipped = cardsFromTop({
    window,
    callouts: callouts.map((one) => ({ ...one, target: flip(one.target) })).toReversed(),
    taken: taken.map(flip),
    content: content.map(flip),
  });
  return flipped.map(({ box, line: [from, to], ...one }) => ({
    ...one,
    box: flip(box),
    line: [flipPoint(from), flipPoint(to)],
  }));
}

interface Taken {
  readonly used: readonly Box[];
  readonly content: readonly Content[];
  readonly targets: readonly Box[];
}
const boxOfBadge = ({ x, y }: Point): Box => ({ x, y, width: badgeSize, height: badgeSize });
// Why: the edge of a badge lies around it.
const badgeEdge = 2;
const farOver = badgeSize / 2;
const mostSteps = 40;
const stepsBetween = (from: number, to: number, step: number): number[] =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, at) => from + at * step);

// Why: on the edge of a thing a badge is as near as beside it, and there can be room only there.
function placesAround(target: Box, corner: Point): Point[] {
  const least = apart + badgeSize;
  const [left, top] = [target.x - least, target.y - least];
  const [right, bottom] = [rightOf(target) + apart, bottomOf(target) + apart];
  const along = (from: number, to: number): number[] =>
    stepsBetween(from, to, Math.max(apart, (to - from) / mostSteps));
  const over = stepsBetween(0, apart + farOver, apart);
  return [
    corner,
    ...along(left, right).flatMap((x) =>
      over.flatMap((far) => [
        { x, y: top + far },
        { x, y: bottom - far },
      ]),
    ),
    ...along(top, bottom).flatMap((y) =>
      over.flatMap((far) => [
        { x: left + far, y },
        { x: right - far, y },
      ]),
    ),
  ].toSorted((one, other) => lengthOf([one, corner]) - lengthOf([other, corner]));
}
function badgeAt(target: Box, window: Size, { used, content, targets }: Taken): Point | undefined {
  const [mostAcross, mostDown] = [window.width - badgeSize, window.height - badgeSize];
  const corner = {
    x: within(rightOf(target) - badgeSize / 2, 0, mostAcross),
    y: within(target.y - badgeSize / 2, 0, mostDown),
  };
  const middle = within(middleOf(target) - badgeSize / 2, 0, mostDown);
  const beside = [
    { x: rightOf(target) + apart, y: middle },
    { x: target.x - apart - badgeSize, y: middle },
  ];
  const inLine = stepsBetween(0, Math.ceil(window.width / badgeSize), 1)
    .flatMap((step) => [-step, step])
    .map((step) => ({ x: corner.x + step * (badgeSize + badgeEdge), y: corner.y }));
  const isOwn = (one: Box): boolean => isTouching(one, target);
  const close = content.filter((one) => isTouching(one, target, 2 * badgeSize));
  const readable = close.filter((one) => !one.isFrame);
  const isFreeOf = (inTheWay: readonly Box[], at: Point, room = badgeEdge): boolean =>
    !inTheWay.some((one) => isTouching(one, boxOfBadge(at), room));
  const mayStand = (at: Point): boolean =>
    at.x >= 0 &&
    at.y >= 0 &&
    at.x <= mostAcross &&
    at.y <= mostDown &&
    isFreeOf(used, at, 0) &&
    isFreeOf(readable.filter(isOwn), at);
  const near = [...beside, ...placesAround(target, corner)].filter(mayStand);
  // Why: a badge on the edge of another key would seem to belong to that one.
  const others = close.filter((one) => !(one.isFrame && isOwn(one)));
  const pointedAt = readable.filter((one) => targets.some((other) => isTouching(one, other)));
  // Why: of a picture that is large a badge hides little, and of a word nearly all.
  const hides = (at: Point, boxes: readonly Box[]): number =>
    boxes.reduce((sum, one) => sum + sharedBy(boxOfBadge(at), one) / (one.width * one.height), 0);
  const leastHiding = (): Point | undefined =>
    near.toSorted(
      (one, other) =>
        hides(one, pointedAt) - hides(other, pointedAt) ||
        hides(one, readable) - hides(other, readable),
    )[0];
  return (
    near.find((at) => isFreeOf(close, at)) ??
    near.find((at) => isFreeOf(others, at)) ??
    near.find((at) => isFreeOf(readable, at)) ??
    leastHiding() ??
    inLine.find(mayStand)
  );
}

function partInWindow(target: Box, { width, height }: Size): Box | undefined {
  const [x, y] = [Math.max(target.x, 0), Math.max(target.y, 0)];
  const part = {
    x,
    y,
    width: Math.min(rightOf(target), width) - x,
    height: Math.min(bottomOf(target), height) - y,
  };
  return part.width > 0 && part.height > 0 ? part : undefined;
}

/**
 * Where each callout stands: as a card beside what it points to, or as a badge when a card or its line
 * would hide `content`, which a person reads or presses. Nothing lies over `taken`, the panels of the
 * tool. Things at the end of the window have their cards stacked from there upwards.
 */
export function placeCallouts(given: Surroundings): ReadonlyMap<string, CalloutPlace> {
  const { window, taken, content } = given;
  const visible = given.callouts
    .flatMap((one): Visible[] => {
      const target = one.target && partInWindow(one.target, window);
      return target && !taken.some((panel) => isAround(panel, target)) ? [{ ...one, target }] : [];
    })
    .toSorted((one, other) => middleOf(one.target) - middleOf(other.target));
  const around = { ...given, callouts: visible };
  const [down, up] = [cardsFromTop(around), cardsFromBottom(around)];
  const cards = up.length > down.length ? up : down;
  const places = new Map<string, CalloutPlace>(
    given.callouts.map(({ id }) => [id, { is: "away" }]),
  );
  const used = [...taken];
  for (const { id, box, line } of cards) {
    places.set(id, { is: "card", box, line });
    used.push(box);
  }
  const targets = visible.map(({ target }) => target);
  for (const { id, target } of visible) {
    const isLeft = places.get(id)?.is === "away";
    const at = isLeft ? badgeAt(target, window, { used, content, targets }) : undefined;
    if (at) {
      places.set(id, { is: "badge", at });
      used.push({ ...at, width: badgeSize, height: badgeSize });
    }
  }
  return places;
}

interface Moved {
  readonly window: Size;
  readonly taken: readonly Box[];
  readonly was: ReadonlyMap<string, Box>;
  readonly now: ReadonlyMap<string, Box>;
}
/**
 * The same places, each moved as far as what it points to: from where that was to where the person sees
 * it now. This costs next to nothing, so it is for as
 * long as the page moves. What would leave the window or come under a panel is only counted.
 */
export function moveCallouts(
  places: ReadonlyMap<string, CalloutPlace>,
  { window, taken, was, now }: Moved,
): ReadonlyMap<string, CalloutPlace> {
  const inside = { x: 0, y: 0, ...window };
  const mayStand = (box: Box): boolean =>
    isAround(inside, box) && !taken.some((one) => isTouching(one, box));
  function moved(id: string, place: CalloutPlace): CalloutPlace {
    const [before, after] = [was.get(id), now.get(id)];
    if (place.is === "away" || !before || !after) {
      return { is: "away" };
    }
    const move = ({ x, y }: Point): Point => ({
      x: x + after.x - before.x,
      y: y + after.y - before.y,
    });
    if (place.is === "badge") {
      const at = move(place.at);
      const box = { ...at, width: badgeSize, height: badgeSize };
      return mayStand(box) ? { is: "badge", at } : { is: "away" };
    }
    const box = { ...place.box, ...move(place.box) };
    const [from, to] = place.line;
    return mayStand(box) ? { is: "card", box, line: [move(from), move(to)] } : { is: "away" };
  }
  return new Map([...places].map(([id, place]) => [id, moved(id, place)]));
}

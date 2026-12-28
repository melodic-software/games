import type { Piece, PlannedShow } from "../../core/plan.ts";

export type Point = readonly [number, number];
export const middleSpot: Point = [0.5, 0.5];
export const wholeInPercent = 100;

/** From a spot in what is seen to the same spot in the file. Shares from 0 to 1. */
export const inFile = ([right, down]: Point, { left, top, width, height }: Piece): Point => [
  left + right * width,
  top + down * height,
];
/** The other way. Outside of 0 to 1, the spot is not seen. */
export const inView = ([right, down]: Point, { left, top, width, height }: Piece): Point => [
  (right - left) / width,
  (down - top) / height,
];

const tenths = 10;
export const inTenths = (amount: number): number => Math.round(amount * tenths) / tenths;
/** In percent of the whole file, as the answers have it. */
export const percentOf = (seen: Point, piece: Piece): [number, number] => {
  const [right, down] = inFile(seen, piece);
  const percent = (share: number): number =>
    inTenths(Math.min(1, Math.max(0, share)) * wholeInPercent);
  return [percent(right), percent(down)];
};
export const shareOf = ([right, down]: readonly number[], piece: Piece): Point =>
  inView([(right ?? 0) / wholeInPercent, (down ?? 0) / wholeInPercent], piece);

/** The picture in every width that can be asked for. A browser takes the one that fits, and shrinks it only a little. */
export const copiesOf = ({ address, widths }: PlannedShow, isClose = false) =>
  widths.map((width) => ({
    address: `${address}?width=${width}${isClose ? "&close" : ""}`,
    width,
  }));

/** For a picture that is a background, where no browser chooses: the smallest copy that is not too small. */
export function copyAt({ address, widths, kind }: PlannedShow, wide: number): string | undefined {
  if (kind !== "picture") {
    return undefined;
  }
  const enough = widths.find((width) => width >= wide) ?? widths.at(-1);
  return enough === undefined ? address : `${address}?width=${enough}`;
}

const leastZoomOnAPart = 1.5;
/** The middle of the part that a question is about, and how far to come closer to it. */
export function closerTo(part: Piece | undefined, shown: Piece) {
  if (!part) {
    return { x: 0.5, y: 0.5, zoom: 2.5 };
  }
  const [x, y] = inView([part.left + part.width / 2, part.top + part.height / 2], shown);
  const zoom = Math.min(shown.width / part.width, shown.height / part.height);
  return { x, y, zoom: Math.max(leastZoomOnAPart, zoom) };
}

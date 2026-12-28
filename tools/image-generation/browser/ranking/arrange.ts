import { bestOf, equalPart, oneUpTo } from "@melodic-software/design-system/packing.ts";

export interface Room {
  readonly width: number;
  readonly height: number;
}
export interface Space {
  readonly gap: number;
  readonly number: number;
}
export interface Arrangement {
  readonly columns: number;
  /** Where the number of each picture stands. Beside, the same space stays free on the other side. */
  readonly number: "below" | "beside";
  readonly width: number;
  readonly height: number;
}

const gainNeededForRows = 1.15;

/** A picture together with the space for its number. */
export function cellOf({ number, width, height }: Arrangement, space: Space): Room {
  return number === "beside"
    ? { width: width + 2 * space.number, height }
    : { width, height: height + space.number };
}

export const meanShape = (shapes: readonly number[]): number =>
  shapes.reduce((sum, one) => sum + one, 0) / shapes.length;

/** The largest equal size for some pictures, with room for a number at each. A shape is width by height. */
export function arrange(shapes: readonly number[], room: Room, space: Space): Arrangement {
  const count = shapes.length;
  const shape = meanShape(shapes);

  function sizeFor(columns: number, number: "below" | "beside"): Arrangement {
    const rows = Math.ceil(count / columns);
    const cellWidth = equalPart(room.width - 2 * space.gap, columns, space.gap);
    const cellHeight = equalPart(room.height - 2 * space.gap, rows, space.gap);
    const pictureWidth = cellWidth - (number === "beside" ? 2 * space.number : 0);
    const pictureHeight = cellHeight - (number === "below" ? space.number : 0);
    const width = Math.max(1, Math.min(pictureWidth, pictureHeight * shape));
    return { columns, number, width: Math.floor(width), height: Math.floor(width / shape) };
  }
  const worthOf = ({ columns, width, height }: Arrangement): number =>
    width * height * (columns === count ? gainNeededForRows : 1);

  const choices = oneUpTo(count).flatMap((columns) => [
    sizeFor(columns, "below"),
    sizeFor(columns, "beside"),
  ]);
  return bestOf(choices, worthOf);
}

/** Whether something of this size fits in both lower corners, beside the last row or under it. */
export function hasFreeCorners(
  count: number,
  arrangement: Arrangement,
  { room, space, corner }: { readonly room: Room; readonly space: Space; readonly corner: Room },
): boolean {
  const { columns } = arrangement;
  const cell = cellOf(arrangement, space);
  const rows = Math.ceil(count / columns);
  const inLastRow = count - (rows - 1) * columns;
  const lengthOf = (cells: number, size: number): number => cells * (size + space.gap) - space.gap;
  const beside = (room.width - lengthOf(inLastRow, cell.width)) / 2;
  const under = (room.height - lengthOf(rows, cell.height)) / 2;
  const isBeside = beside >= corner.width && under + cell.height >= corner.height;
  return isBeside || under >= corner.height;
}

import { cellAt, type HeightField } from "./height-field.ts";

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

export function clampedHeight(field: HeightField, x: number, z: number): number {
  const { columns, rows, cellSize, minX, minZ } = field;
  const across = clamp((x - minX) / cellSize - 0.5, 0, columns - 1);
  const along = clamp((z - minZ) / cellSize - 0.5, 0, rows - 1);
  const column = Math.min(Math.floor(across), Math.max(0, columns - 2));
  const row = Math.min(Math.floor(along), Math.max(0, rows - 2));
  const nextColumn = Math.min(column + 1, columns - 1);
  const nextRow = Math.min(row + 1, rows - 1);
  const shareX = across - column;
  const shareZ = along - row;
  const height = (ofRow: number): number =>
    field.heightAt(ofRow * columns + column) * (1 - shareX) +
    field.heightAt(ofRow * columns + nextColumn) * shareX;
  return height(row) * (1 - shareZ) + height(nextRow) * shareZ;
}

export function interpolateHeight(field: HeightField, x: number, z: number): number | undefined {
  return cellAt(field, x, z) === undefined ? undefined : clampedHeight(field, x, z);
}

export function gradientAt(
  field: HeightField,
  x: number,
  z: number,
  spacing = field.cellSize,
): readonly [x: number, z: number] | undefined {
  if (!(spacing > 0)) {
    throw new RangeError("A gradient needs a spacing above zero.");
  }
  if (cellAt(field, x, z) === undefined) {
    return undefined;
  }
  const { columns, rows, cellSize, minX, minZ } = field;
  const ends = (at: number, min: number, count: number): readonly [from: number, to: number] => {
    const first = min + cellSize / 2;
    const last = first + (count - 1) * cellSize;
    return [clamp(at - spacing, first, last), clamp(at + spacing, first, last)];
  };
  const [west, east] = ends(x, minX, columns);
  const [north, south] = ends(z, minZ, rows);
  const riseX = clampedHeight(field, east, z) - clampedHeight(field, west, z);
  const riseZ = clampedHeight(field, x, south) - clampedHeight(field, x, north);
  return [east > west ? riseX / (east - west) : 0, south > north ? riseZ / (south - north) : 0];
}

export interface Grid {
  readonly columns: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly minX: number;
  readonly minZ: number;
}

export interface HeightField extends Grid {
  heightAt(cell: number): number;
}

export function createHeightField(grid: Grid, heights: ArrayLike<number>): HeightField {
  const { columns, rows, cellSize, minX, minZ } = grid;
  const isGrid =
    Number.isSafeInteger(columns) &&
    Number.isSafeInteger(rows) &&
    Math.min(columns, rows) > 0 &&
    cellSize > 0 &&
    [cellSize, minX, minZ].every(Number.isFinite);
  if (!isGrid) {
    throw new RangeError(
      "A grid needs at least one column and one row, a cell size above zero, and a finite place.",
    );
  }
  if (heights.length !== columns * rows) {
    throw new RangeError(`${columns * rows} cells were given ${heights.length} heights.`);
  }
  const invalid = Array.prototype.findIndex.call(heights, (height) => !Number.isFinite(height));
  if (invalid >= 0) {
    throw new RangeError(`The height of cell ${invalid} is not a finite number.`);
  }
  return {
    columns,
    rows,
    cellSize,
    minX,
    minZ,
    heightAt(cell) {
      const height = heights[cell];
      if (height === undefined) {
        throw new RangeError(`There is no cell ${cell}.`);
      }
      return height;
    },
  };
}

export function cellAt(grid: Grid, x: number, z: number): number | undefined {
  const { columns, rows, cellSize, minX, minZ } = grid;
  const column = Math.floor((x - minX) / cellSize);
  const row = Math.floor((z - minZ) / cellSize);
  const isInside = column >= 0 && column < columns && row >= 0 && row < rows;
  return isInside ? row * columns + column : undefined;
}

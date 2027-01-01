import TinyQueue from "tinyqueue";

export interface Medium {
  readonly columns: number;
  readonly rows: number;
  readonly cellSize: number;
  speedAt(cell: number): number;
}

export interface Front {
  seed(cell: number): void;
  advance(seconds: number): readonly number[];
  arrivalTimeAt(cell: number): number | undefined;
}

interface Trial {
  readonly cell: number;
  readonly arrival: number;
}

// https://en.wikipedia.org/wiki/Fast_marching_method
export function createFront(medium: Medium): Front {
  const { columns, rows, cellSize } = medium;
  const cells = columns * rows;
  const isGrid = Number.isSafeInteger(columns) && Number.isSafeInteger(rows) && cells > 0;
  if (!(isGrid && columns > 0 && cellSize > 0 && Number.isFinite(cellSize))) {
    throw new RangeError("A medium needs at least one cell, and a cell size above zero.");
  }
  const arrivals = new Float64Array(cells).fill(Number.POSITIVE_INFINITY);
  const isReached = new Uint8Array(cells);
  const trials = new TinyQueue<Trial>(
    [],
    (one, other) => one.arrival - other.arrival || one.cell - other.cell,
  );
  let now = 0;

  const reachedAt = (cell: number): number =>
    isReached[cell] === 1 ? (arrivals[cell] as number) : Number.POSITIVE_INFINITY;

  const propose = (cell: number, arrival: number): void => {
    if (arrival < (arrivals[cell] as number)) {
      arrivals[cell] = arrival;
      trials.push({ cell, arrival });
    }
  };

  const arrivalFrom = (acrossX: number, acrossZ: number, crossing: number): number => {
    const earlier = Math.min(acrossX, acrossZ);
    const lag = Math.max(acrossX, acrossZ) - earlier;
    return lag < crossing
      ? earlier + (lag + Math.sqrt(2 * crossing * crossing - lag * lag)) / 2
      : earlier + crossing;
  };

  const visit = (column: number, row: number): void => {
    const cell = row * columns + column;
    const isInside = column >= 0 && column < columns && row >= 0 && row < rows;
    if (!isInside || isReached[cell] === 1) {
      return;
    }
    const crossing = cellSize / speedOf(cell);
    const west = column > 0 ? reachedAt(cell - 1) : Number.POSITIVE_INFINITY;
    const east = column < columns - 1 ? reachedAt(cell + 1) : Number.POSITIVE_INFINITY;
    const north = row > 0 ? reachedAt(cell - columns) : Number.POSITIVE_INFINITY;
    const south = row < rows - 1 ? reachedAt(cell + columns) : Number.POSITIVE_INFINITY;
    propose(cell, arrivalFrom(Math.min(west, east), Math.min(north, south), crossing));
  };

  const speedOf = (cell: number): number => {
    const speed = medium.speedAt(cell);
    if (!(speed >= 0 && Number.isFinite(speed))) {
      throw new RangeError(`The speed in cell ${cell} is ${speed}, not zero or more.`);
    }
    return speed;
  };

  const requireCell = (cell: number): void => {
    if (!(Number.isSafeInteger(cell) && cell >= 0 && cell < cells)) {
      throw new RangeError(`There is no cell ${cell}.`);
    }
  };

  return {
    seed(cell) {
      requireCell(cell);
      if (speedOf(cell) > 0) {
        propose(cell, now);
      }
    },
    advance(seconds) {
      if (!(seconds >= 0 && Number.isFinite(seconds))) {
        throw new RangeError("A front advances by zero seconds or more.");
      }
      now += seconds;
      const reached: number[] = [];
      for (let next = trials.peek(); next && next.arrival <= now; next = trials.peek()) {
        trials.pop();
        const { cell } = next;
        if (isReached[cell] === 0) {
          isReached[cell] = 1;
          reached.push(cell);
          const column = cell % columns;
          const row = (cell - column) / columns;
          visit(column - 1, row);
          visit(column + 1, row);
          visit(column, row - 1);
          visit(column, row + 1);
        }
      }
      return reached;
    },
    arrivalTimeAt(cell) {
      requireCell(cell);
      return isReached[cell] === 1 ? arrivals[cell] : undefined;
    },
  };
}

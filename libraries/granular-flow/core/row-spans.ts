export interface Rectangle {
  readonly firstColumn: number;
  readonly lastColumn: number;
  readonly firstRow: number;
  readonly lastRow: number;
}

export class RowSpans {
  readonly #columns: number;
  readonly #first: Int32Array;
  readonly #last: Int32Array;
  #firstRow: number;
  #lastRow = -1;

  constructor(columns: number, rows: number) {
    this.#columns = columns;
    this.#first = new Int32Array(rows).fill(columns);
    this.#last = new Int32Array(rows).fill(-1);
    this.#firstRow = rows;
  }

  get isEmpty(): boolean {
    return this.#lastRow < 0;
  }

  include(column: number, row: number): void {
    this.#widen(row, column, column);
  }

  includeAll(other: RowSpans): void {
    for (let row = other.#firstRow; row <= other.#lastRow; row += 1) {
      this.#widen(row, other.#first[row] as number, other.#last[row] as number);
    }
  }

  clear(): void {
    if (!this.isEmpty) {
      this.#first.fill(this.#columns, this.#firstRow, this.#lastRow + 1);
      this.#last.fill(-1, this.#firstRow, this.#lastRow + 1);
      this.#firstRow = this.#first.length;
      this.#lastRow = -1;
    }
  }

  get bounds(): Rectangle | undefined {
    if (this.isEmpty) {
      return undefined;
    }
    const [firstRow, lastRow] = [this.#firstRow, this.#lastRow];
    return {
      firstColumn: this.#first.subarray(firstRow, lastRow + 1).reduce((a, b) => Math.min(a, b)),
      lastColumn: this.#last.subarray(firstRow, lastRow + 1).reduce((a, b) => Math.max(a, b)),
      firstRow,
      lastRow,
    };
  }

  forEachWithNeighbors(visit: (cell: number, column: number, row: number) => void): void {
    const columns = this.#columns;
    const rows = this.#first.length;
    const end = Math.min(rows - 1, this.#lastRow + 1);
    for (let row = Math.max(0, this.#firstRow - 1); row <= end; row += 1) {
      const above = Math.max(0, row - 1);
      const below = Math.min(rows - 1, row + 1);
      const first = Math.min(
        this.#first[above] as number,
        (this.#first[row] as number) - 1,
        this.#first[below] as number,
      );
      const last = Math.max(
        this.#last[above] as number,
        (this.#last[row] as number) + 1,
        this.#last[below] as number,
      );
      for (let column = Math.max(0, first); column <= Math.min(columns - 1, last); column += 1) {
        visit(row * columns + column, column, row);
      }
    }
  }

  #widen(row: number, first: number, last: number): void {
    if (last < first) {
      return;
    }
    this.#first[row] = Math.min(first, this.#first[row] as number);
    this.#last[row] = Math.max(last, this.#last[row] as number);
    this.#firstRow = Math.min(row, this.#firstRow);
    this.#lastRow = Math.max(row, this.#lastRow);
  }
}

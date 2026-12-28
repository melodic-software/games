/** The rules: leaves drift, and a frog hops from row to row until it is on the far bank. */

export const size = { width: 1600, height: 900 };
export const bank = 120;
const rows = 5;
export const middleRow = Math.ceil(rows / 2);
const rowHeight = (size.height - 2 * bank) / rows;
const outOfSight = 200;
const lap = size.width + 2 * outOfSight;
const leavesInRow = 5;
const rowShift = 130;
const drift = { slowest: 50, perRow: 14 };
const leafSizes = { smallest: 62, count: 5, growth: 5, stride: 7 };
const edge = 40;
const seconds = { hop: 0.35, splash: 0.9 };
const leanSpeed = 260;

export interface Leaf {
  readonly row: number;
  readonly across: number;
  readonly down: number;
  readonly radius: number;
}
export interface Frog {
  readonly across: number;
  readonly down: number;
  /** From 0 to 1 while it is in the air. */
  readonly hop: number;
  /** From 0 to 1 while it is in the water. */
  readonly splash: number;
}

const downOf = (row: number): number => size.height - bank - (row - 0.5) * rowHeight;
const speedOf = (row: number): number =>
  (row % 2 === 0 ? -1 : 1) * (drift.slowest + row * drift.perRow);

export const leavesAt = (time: number): Leaf[] =>
  Array.from({ length: rows * leavesInRow }, (_, index) => {
    const row = 1 + (index % rows);
    const place = Math.floor(index / rows) * (lap / leavesInRow) + row * rowShift;
    const across = (((place + time * speedOf(row)) % lap) + lap) % lap;
    const { smallest, count, growth, stride } = leafSizes;
    const radius = smallest + ((index * stride) % count) * growth;
    return { row, across: across - outOfSight, down: downOf(row), radius };
  });

export function openStream() {
  let time = 0;
  let row = 0;
  let across = size.width / 2;
  let since = 0;
  let doing: "sits" | "hops" | "sinks" = "sits";
  let crossings = 0;

  function begin(at = 0): void {
    row = at;
    doing = "sits";
    since = 0;
    across = leafNear(size.width / 2)?.across ?? size.width / 2;
  }
  const leafNear = (place: number): Leaf | undefined =>
    leavesAt(time)
      .filter((leaf) => leaf.row === row)
      .toSorted((one, other) => Math.abs(one.across - place) - Math.abs(other.across - place))[0];
  const isOnLand = (): boolean => row === 0 || row > rows;

  function land(): void {
    const leaf = leafNear(across);
    doing = isOnLand() || (leaf && Math.abs(leaf.across - across) < leaf.radius) ? "sits" : "sinks";
    since = 0;
    if (row > rows) {
      crossings += 1;
      begin();
    }
  }

  return {
    begin,
    get crossings(): number {
      return crossings;
    },
    get time(): number {
      return time;
    },
    get frog(): Frog {
      const share = Math.min(1, since / seconds.hop);
      const down = doing === "hops" ? downOf(row - 1 + share) : downOf(row);
      return {
        across,
        down: Math.min(down, size.height - bank / 2),
        hop: doing === "hops" ? share : 0,
        splash: doing === "sinks" ? Math.min(1, since / seconds.splash) : 0,
      };
    },
    hop(): void {
      if (doing === "sits") {
        doing = "hops";
        since = 0;
        row += 1;
      }
    },
    step(passed: number, lean: number): void {
      time += passed;
      since += passed;
      across = Math.min(size.width - edge, Math.max(edge, across + lean * leanSpeed * passed));
      if (doing === "sits" && !isOnLand()) {
        across += speedOf(row) * passed;
        const leaf = leafNear(across);
        if (
          !leaf ||
          Math.abs(leaf.across - across) > leaf.radius ||
          across > size.width - edge - 1
        ) {
          land();
        }
      } else if (doing === "hops" && since > seconds.hop) {
        land();
      } else if (doing === "sinks" && since > seconds.splash) {
        begin();
      }
    },
  };
}

export interface Trigonometry {
  readonly sin: (radians: number) => number;
  readonly cos: (radians: number) => number;
  readonly atan2: (y: number, x: number) => number;
}

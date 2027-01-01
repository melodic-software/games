export type TracerAt = (cell: number, height: number, tracer: number) => number;

export class Bed {
  readonly depths: Float64Array;
  readonly #floor: Float64Array;
  readonly #tracers: number;
  readonly #undisturbedTracerAt: TracerAt;
  readonly #depositDepths: Float64Array;
  readonly #depositTracers: Float64Array;

  constructor(
    floor: Float64Array,
    depths: Float64Array,
    tracers: number,
    undisturbedTracerAt: TracerAt,
  ) {
    this.#floor = floor;
    this.depths = depths;
    this.#tracers = tracers;
    this.#undisturbedTracerAt = undisturbedTracerAt;
    this.#depositDepths = new Float64Array(depths.length);
    this.#depositTracers = new Float64Array(depths.length * tracers);
  }

  erode(cell: number, wanted: number, tracersOut: Float64Array, slot: number): number {
    const bedDepth = this.depths[cell] as number;
    const depositDepth = this.#depositDepths[cell] as number;
    const eroded = Math.min(wanted, bedDepth);
    const fromDeposit = Math.min(eroded, depositDepth);
    const fromUndisturbed = eroded - fromDeposit;
    const depositShare = depositDepth > 0 ? fromDeposit / depositDepth : 0;
    const middle = (this.#floor[cell] as number) + bedDepth - fromDeposit - fromUndisturbed / 2;
    for (let tracer = 0; tracer < this.#tracers; tracer += 1) {
      const own = cell * this.#tracers + tracer;
      const leaving = (this.#depositTracers[own] as number) * depositShare;
      const undisturbed =
        fromUndisturbed > 0 ? fromUndisturbed * this.#undisturbedTracerAt(cell, middle, tracer) : 0;
      this.#depositTracers[own] = (this.#depositTracers[own] as number) - leaving;
      tracersOut[slot + tracer] = (tracersOut[slot + tracer] as number) + leaving + undisturbed;
    }
    this.#depositDepths[cell] = depositDepth - fromDeposit;
    this.depths[cell] = bedDepth - eroded;
    return eroded;
  }

  deposit(cell: number, depth: number, tracersIn: Float64Array, slot: number): void {
    this.depths[cell] = (this.depths[cell] as number) + depth;
    this.#depositDepths[cell] = (this.#depositDepths[cell] as number) + depth;
    for (let tracer = 0; tracer < this.#tracers; tracer += 1) {
      const own = cell * this.#tracers + tracer;
      this.#depositTracers[own] =
        (this.#depositTracers[own] as number) + (tracersIn[slot + tracer] as number);
    }
  }

  surfaceTracerAt(cell: number, tracer: number): number {
    const depositDepth = this.#depositDepths[cell] as number;
    return depositDepth > 0
      ? (this.#depositTracers[cell * this.#tracers + tracer] as number) / depositDepth
      : this.#undisturbedTracerAt(
          cell,
          (this.#floor[cell] as number) + (this.depths[cell] as number),
          tracer,
        );
  }
}

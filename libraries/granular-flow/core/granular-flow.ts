import type { HeightField } from "@melodic-software/height-field";

import { Bed, type TracerAt } from "./bed.ts";
import { type Rectangle, RowSpans } from "./row-spans.ts";
import {
  type GranularSettings,
  requireValid,
  restingSlopeOf,
  startingGranularSettings,
} from "./settings.ts";

const sides = ["minX", "maxX", "minZ", "maxZ"] as const;
export type Side = (typeof sides)[number];
type Velocity = readonly [x: number, z: number];

export interface GranularFlowOptions {
  readonly floor: HeightField;
  readonly bedDepthAt?: (cell: number) => number;
  readonly tracers?: number;
  readonly bedTracerAt?: TracerAt;
  readonly outlets?: readonly Side[];
  readonly settings?: GranularSettings;
}

export interface PouredMaterial {
  readonly velocity?: Velocity;
  readonly tracers?: readonly number[];
}

export interface GranularFlow extends HeightField {
  readonly isAtRest: boolean;
  flowDepthAt(cell: number): number;
  velocityAt(cell: number): Velocity;
  tracerAt(cell: number, tracer: number): number;
  pour(cell: number, depth: number, material?: PouredMaterial): void;
  entrain(cell: number, depth: number, velocity?: Velocity): number;
  step(seconds: number): void;
  takeDirtyRectangle(): Rectangle | undefined;
}

const MOMENTUM_X = 1;
const MOMENTUM_Z = 2;
const TRACERS = 3;
const MIN_X = 0;
const MAX_X = 1;
const MIN_Z = 2;
const MAX_Z = 3;
const LARGEST_SHARE = 1 / sides.length;
const COURANT_NUMBER = 0.2;

const opposite = (side: number): number => (side % 2 === 0 ? side + 1 : side - 1);
const momentumToward = (side: number): number => (side < MIN_Z ? MOMENTUM_X : MOMENTUM_Z);

const requireAmount = (name: string, amount: number): void => {
  if (!(amount >= 0 && Number.isFinite(amount))) {
    throw new RangeError(`${name} is ${amount}, not zero or more.`);
  }
};

const requireVelocity = (velocity: Velocity): void => {
  if (!velocity.every(Number.isFinite)) {
    throw new RangeError("A velocity is finite.");
  }
};

function edgesOf({ columns, rows }: HeightField): Uint8Array {
  const edges = new Uint8Array(columns * rows);
  const mark = (cell: number, side: number): void => {
    edges[cell] = (edges[cell] as number) | (1 << side);
  };
  for (let row = 0; row < rows; row += 1) {
    mark(row * columns, MIN_X);
    mark(row * columns + columns - 1, MAX_X);
  }
  for (let column = 0; column < columns; column += 1) {
    mark(column, MIN_Z);
    mark((rows - 1) * columns + column, MAX_Z);
  }
  return edges;
}

export function createGranularFlow(options: GranularFlowOptions): GranularFlow {
  return new TwoLayerFlow(options);
}

class TwoLayerFlow implements GranularFlow {
  readonly columns: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly minX: number;
  readonly minZ: number;
  readonly #settings: GranularSettings;
  readonly #cells: number;
  readonly #floor: Float64Array;
  readonly #bed: Bed;
  readonly #tracers: number;
  readonly #parts: number;
  readonly #flow: Float64Array;
  readonly #change: Float64Array;
  readonly #strides: readonly number[];
  readonly #isOutlet: readonly boolean[];
  readonly #edges: Uint8Array;
  readonly #longestSubstep: number;
  readonly #restingSlope: number;
  readonly #touched: RowSpans;
  readonly #dirty: RowSpans;
  readonly #active: RowSpans;
  #fastest = 0;

  constructor({
    floor,
    bedDepthAt = () => 0,
    tracers = 0,
    bedTracerAt = () => 0,
    outlets = [],
    settings = startingGranularSettings,
  }: GranularFlowOptions) {
    requireValid(settings, floor.cellSize);
    if (!(Number.isSafeInteger(tracers) && tracers >= 0)) {
      throw new RangeError("The number of tracers is a whole number, zero or more.");
    }
    const { columns, rows } = floor;
    const cells = columns * rows;
    this.columns = columns;
    this.rows = rows;
    this.cellSize = floor.cellSize;
    this.minX = floor.minX;
    this.minZ = floor.minZ;
    this.#settings = settings;
    this.#cells = cells;
    this.#floor = Float64Array.from({ length: cells }, (_, cell) => floor.heightAt(cell));
    const bedDepths = Float64Array.from({ length: cells }, (_, cell) => bedDepthAt(cell));
    for (const depth of bedDepths) {
      requireAmount("The depth of the bed", depth);
    }
    this.#bed = new Bed(this.#floor, bedDepths, tracers, bedTracerAt);
    this.#tracers = tracers;
    this.#parts = TRACERS + tracers;
    this.#flow = new Float64Array(cells * this.#parts);
    this.#change = new Float64Array(cells * this.#parts);
    this.#strides = [-1, 1, -columns, columns];
    this.#isOutlet = sides.map((side) => outlets.includes(side));
    this.#edges = edgesOf(floor);
    this.#restingSlope = restingSlopeOf(settings, floor.cellSize);
    this.#longestSubstep = 0.1 * Math.sqrt(floor.cellSize / settings.gravity);
    this.#touched = new RowSpans(columns, rows);
    this.#dirty = new RowSpans(columns, rows);
    this.#active = new RowSpans(columns, rows);
    for (let row = 0; row < rows; row += 1) {
      this.#active.include(0, row);
      this.#active.include(columns - 1, row);
    }
  }

  get isAtRest(): boolean {
    return this.#active.isEmpty;
  }

  heightAt(cell: number): number {
    this.#requireCell(cell);
    return this.#height(cell);
  }

  flowDepthAt(cell: number): number {
    this.#requireCell(cell);
    return this.#depth(cell);
  }

  velocityAt(cell: number): Velocity {
    const depth = this.flowDepthAt(cell);
    return depth > 0
      ? [this.#part(cell, MOMENTUM_X) / depth, this.#part(cell, MOMENTUM_Z) / depth]
      : [0, 0];
  }

  tracerAt(cell: number, tracer: number): number {
    const depth = this.flowDepthAt(cell);
    if (!(Number.isSafeInteger(tracer) && tracer >= 0 && tracer < this.#tracers)) {
      throw new RangeError(`There is no tracer ${tracer}.`);
    }
    return depth > 0
      ? this.#part(cell, TRACERS + tracer) / depth
      : this.#bed.surfaceTracerAt(cell, tracer);
  }

  pour(cell: number, depth: number, { velocity = [0, 0], tracers }: PouredMaterial = {}): void {
    this.#requireCell(cell);
    requireAmount("The poured depth", depth);
    requireVelocity(velocity);
    const carried = tracers ?? new Array<number>(this.#tracers).fill(0);
    if (carried.length !== this.#tracers) {
      throw new RangeError(`${this.#tracers} tracers were given ${carried.length} shares.`);
    }
    for (const share of carried) {
      requireAmount("The share of a tracer", share);
    }
    if (depth > 0) {
      carried.forEach((share, tracer) => {
        this.#add(cell, TRACERS + tracer, depth * share);
      });
      this.#addMoving(cell, depth, velocity);
    }
  }

  entrain(cell: number, depth: number, velocity: Velocity = [0, 0]): number {
    this.#requireCell(cell);
    requireAmount("The entrained depth", depth);
    requireVelocity(velocity);
    const entrained = this.#erode(cell, depth);
    if (entrained > 0) {
      this.#addMoving(cell, entrained, velocity);
    }
    return entrained;
  }

  step(seconds: number): void {
    requireAmount("The duration of a step", seconds);
    let remaining = seconds;
    while (remaining > 0 && !this.isAtRest) {
      const longest = Math.min(
        this.#longestSubstep,
        (COURANT_NUMBER * this.cellSize) / this.#fastest,
      );
      const substeps = Math.ceil(remaining / longest);
      const duration = remaining / substeps;
      this.#advance(duration);
      remaining = substeps === 1 ? 0 : remaining - duration;
    }
  }

  takeDirtyRectangle(): Rectangle | undefined {
    const { bounds } = this.#dirty;
    this.#dirty.clear();
    return bounds;
  }

  #requireCell(cell: number): void {
    if (!(Number.isSafeInteger(cell) && cell >= 0 && cell < this.#cells)) {
      throw new RangeError(`There is no cell ${cell}.`);
    }
  }

  #part(cell: number, part: number): number {
    return this.#flow[cell * this.#parts + part] as number;
  }

  #add(cell: number, part: number, amount: number): void {
    const index = cell * this.#parts + part;
    this.#flow[index] = (this.#flow[index] as number) + amount;
  }

  #depth(cell: number): number {
    return this.#part(cell, 0);
  }

  #height(cell: number): number {
    return (this.#floor[cell] as number) + (this.#bed.depths[cell] as number) + this.#depth(cell);
  }

  #addMoving(cell: number, depth: number, [x, z]: Velocity): void {
    this.#add(cell, 0, depth);
    this.#add(cell, MOMENTUM_X, depth * x);
    this.#add(cell, MOMENTUM_Z, depth * z);
    this.#include(this.#active, cell);
    this.#include(this.#dirty, cell);
    this.#noteSpeed(cell);
  }

  #include(spans: RowSpans, cell: number): void {
    const column = cell % this.columns;
    spans.include(column, (cell - column) / this.columns);
  }

  #noteSpeed(cell: number): void {
    const depth = this.#depth(cell);
    const x = this.#part(cell, MOMENTUM_X) / depth;
    const z = this.#part(cell, MOMENTUM_Z) / depth;
    const wave = Math.sqrt(this.#settings.gravity * depth);
    this.#fastest = Math.max(this.#fastest, Math.sqrt(x * x + z * z) + wave);
  }

  #erode(cell: number, depth: number): number {
    return this.#bed.erode(cell, depth, this.#flow, cell * this.#parts + TRACERS);
  }

  #settle(cell: number): void {
    const from = cell * this.#parts;
    this.#bed.deposit(cell, this.#depth(cell), this.#flow, from + TRACERS);
    this.#flow.fill(0, from, from + this.#parts);
  }

  #isEdge(cell: number, side: number): boolean {
    return ((this.#edges[cell] as number) & (1 << side)) !== 0;
  }

  #slopeToward(side: number, cell: number): number {
    const stride = this.#strides[side] as number;
    if (!this.#isEdge(cell, side)) {
      return (this.#height(cell) - this.#height(cell + stride)) / this.cellSize;
    }
    const isContinued = this.#isOutlet[side] && !this.#isEdge(cell, opposite(side));
    return isContinued
      ? ((this.#floor[cell - stride] as number) - (this.#floor[cell] as number)) / this.cellSize
      : 0;
  }

  #advance(duration: number): void {
    const active = this.#active;
    const touched = this.#touched;
    active.forEachWithNeighbors((cell, column, row) => {
      if (this.#exchange(cell, duration)) {
        touched.include(column, row);
      }
    });
    active.clear();
    active.includeAll(touched);
    active.forEachWithNeighbors((cell) => {
      if (!this.#isEdge(cell, MAX_X)) {
        this.#crossFace(cell, MAX_X, duration);
      }
      if (!this.#isEdge(cell, MAX_Z)) {
        this.#crossFace(cell, MAX_Z, duration);
      }
      this.#leave(cell, duration);
    });
    this.#fastest = 0;
    active.forEachWithNeighbors((cell, column, row) => {
      if (this.#applyChange(cell)) {
        touched.include(column, row);
      }
    });
    active.includeAll(touched);
    this.#dirty.includeAll(touched);
    touched.clear();
  }

  #exchange(cell: number, duration: number): boolean {
    const { gravity, staticFriction, kineticFriction, entrainmentRate, minimumDepth } =
      this.#settings;
    const west = Math.max(0, this.#slopeToward(MIN_X, cell));
    const east = Math.max(0, this.#slopeToward(MAX_X, cell));
    const north = Math.max(0, this.#slopeToward(MIN_Z, cell));
    const south = Math.max(0, this.#slopeToward(MAX_Z, cell));
    const slopeX = east - west;
    const slopeZ = south - north;
    const slope = Math.sqrt(slopeX * slopeX + slopeZ * slopeZ);
    const steepest = Math.max(west, east, north, south);
    const steepness = Math.max(slope, steepest);
    if (steepness > staticFriction) {
      const excess = ((steepness - kineticFriction) * this.cellSize) / 2;
      this.#mobilize(cell, Math.max(excess, 2 * minimumDepth));
    }
    const depth = this.#depth(cell);
    if (depth <= 0) {
      return false;
    }
    const speed = depth < minimumDepth ? 0 : this.#accelerate(cell, slopeX, slopeZ, duration);
    const isSpent = speed * speed <= 2 * gravity * minimumDepth && steepness <= this.#restingSlope;
    if (depth < minimumDepth || isSpent) {
      this.#settle(cell);
    } else if (slope > kineticFriction) {
      this.#add(cell, 0, this.#erode(cell, entrainmentRate * speed * duration * depth));
    }
    return true;
  }

  #mobilize(cell: number, wanted: number): void {
    const missing = wanted - this.#depth(cell);
    if (missing > 0 && (this.#bed.depths[cell] as number) > this.#settings.minimumDepth) {
      this.#add(cell, 0, this.#erode(cell, missing));
    }
  }

  // https://doi.org/10.1038/ncomms4417
  #accelerate(cell: number, slopeX: number, slopeZ: number, duration: number): number {
    const { gravity, kineticFriction, weakenedFriction, weakeningSpeed, turbulentFriction } =
      this.#settings;
    const depth = this.#depth(cell);
    const beforeX = this.#part(cell, MOMENTUM_X) / depth;
    const beforeZ = this.#part(cell, MOMENTUM_Z) / depth;
    const before = Math.sqrt(beforeX * beforeX + beforeZ * beforeZ);
    const friction =
      weakenedFriction + (kineticFriction - weakenedFriction) / (1 + before / weakeningSpeed);
    const pull = (gravity * duration) / (1 + slopeX * slopeX + slopeZ * slopeZ);
    const x = beforeX + pull * slopeX;
    const z = beforeZ + pull * slopeZ;
    const speed = Math.sqrt(x * x + z * z);
    const drag = (gravity * duration * speed) / (turbulentFriction * depth);
    const slowed = Math.max(0, speed - pull * friction) / (1 + drag);
    const kept = speed > 0 ? (slowed / speed) * depth : 0;
    const index = cell * this.#parts;
    this.#flow[index + MOMENTUM_X] = x * kept;
    this.#flow[index + MOMENTUM_Z] = z * kept;
    return slowed;
  }

  #collapseSpeed(cell: number, side: number): number {
    const depth = this.#depth(cell);
    const slope = this.#slopeToward(side, cell);
    const excess = (slope - this.#settings.kineticFriction) * this.cellSize;
    if (depth <= 0 || excess <= 0) {
      return 0;
    }
    const balancing = Math.max(0, this.#slopeToward(opposite(side), cell));
    const unbalanced = slope - balancing;
    const share = unbalanced <= this.#settings.kineticFriction ? 1 : Math.min(1, balancing / slope);
    return Math.sqrt(this.#settings.gravity * Math.min(depth, excess)) * share;
  }

  #crossFace(cell: number, side: number, duration: number): void {
    const next = cell + (this.#strides[side] as number);
    const depth = this.#depth(cell) + this.#depth(next);
    if (depth <= 0) {
      return;
    }
    const part = momentumToward(side);
    const velocity =
      (this.#part(cell, part) + this.#part(next, part)) / depth +
      this.#collapseSpeed(cell, side) -
      this.#collapseSpeed(next, opposite(side));
    const [donor, receiver] = velocity > 0 ? [cell, next] : [next, cell];
    const climb = this.#height(receiver) - this.#height(donor);
    if (velocity * velocity > 2 * this.#settings.gravity * climb) {
      this.#move(donor, receiver, (Math.abs(velocity) * duration) / this.cellSize);
    }
  }

  #leave(cell: number, duration: number): void {
    const depth = this.#depth(cell);
    if (this.#edges[cell] === 0 || depth <= 0) {
      return;
    }
    for (let side = 0; side < sides.length; side += 1) {
      const outward = side % 2 === 0 ? -1 : 1;
      if (this.#isOutlet[side] && this.#isEdge(cell, side)) {
        const carried = (this.#part(cell, momentumToward(side)) / depth) * outward;
        const speed = Math.max(0, carried + this.#collapseSpeed(cell, side));
        this.#move(cell, undefined, (speed * duration) / this.cellSize);
      }
    }
  }

  #move(donor: number, receiver: number | undefined, wantedShare: number): void {
    const share = Math.min(wantedShare, LARGEST_SHARE);
    const change = this.#change;
    for (let part = 0; part < this.#parts; part += 1) {
      const amount = this.#part(donor, part) * share;
      const from = donor * this.#parts + part;
      change[from] = (change[from] as number) - amount;
      if (receiver !== undefined) {
        const to = receiver * this.#parts + part;
        change[to] = (change[to] as number) + amount;
      }
    }
  }

  #applyChange(cell: number): boolean {
    for (let part = 0; part < this.#parts; part += 1) {
      const index = cell * this.#parts + part;
      this.#add(cell, part, this.#change[index] as number);
      this.#change[index] = 0;
    }
    const isFlowing = this.#depth(cell) > 0;
    if (isFlowing) {
      this.#noteSpeed(cell);
    }
    return isFlowing;
  }
}

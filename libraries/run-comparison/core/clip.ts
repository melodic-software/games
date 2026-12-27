import type { Setting } from "@melodic-software/tuning-values/value.ts";

export type Place = readonly number[];
type Settings = Readonly<Record<string, Setting>>;

export interface Happened {
  readonly tick: number;
  readonly kind: string;
  readonly thing?: string | null;
}

export interface Clip<Moment> {
  readonly from: number;
  readonly moments: readonly Moment[];
  readonly happened: readonly Happened[];
  readonly end: string;
}
export interface Ask {
  readonly from: number;
  readonly until: number;
  readonly settings: Settings;
}
export interface Beside<Moment> {
  run(ask: Ask): Clip<Moment> | Promise<Clip<Moment>>;
}

export interface Reading<Moment> {
  readonly thing: string;
  readonly placeOf: (moment: Moment) => Place | undefined;
  readonly aimOf?: ((moment: Moment) => Place | undefined) | undefined;
  readonly factOf?: ((moment: Moment) => number | undefined) | undefined;
  readonly isPeak?: boolean | undefined;
}

export const apart = (one: Place, other: Place): number =>
  Math.hypot(...one.map((number, axis) => number - (other[axis] ?? 0)));

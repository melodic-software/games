export interface Scale {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

const wholeInPercent = 100;

export const percentOf = (share: number): string => `${share * wholeInPercent}%`;

/** The nearest step of a scale. Rounded, because 0.1 added up ten times is not quite 1. */
export function snapTo({ min, max, step }: Scale, value: number): number {
  const snapped = min + Math.round((value - min) / step) * step;
  return clamp(Number(snapped.toFixed(6)), min, max);
}

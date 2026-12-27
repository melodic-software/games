export interface Measured {
  readonly first: number;
  readonly second: number;
  readonly firstAfterSecond: number;
  readonly secondAfterFirst: number;
}
export type Bond =
  | { readonly kind: "apart" | "either" | "mixes" }
  | { readonly kind: "stops" | "wakes"; readonly by: "first" | "second" };

const muchOff = 1 / 3;

export function bondOf(measured: Measured, least = 0, isAll = true): Bond {
  const { first, second, firstAfterSecond, secondAfterFirst } = measured;
  const largest = Math.max(first, second, firstAfterSecond, secondAfterFirst);
  if (largest <= least) {
    return { kind: "apart" };
  }
  const isNothing = (distance: number): boolean => isAll && distance <= least;
  if (isNothing(firstAfterSecond) && isNothing(secondAfterFirst)) {
    return { kind: "either" };
  }
  for (const [by, alone, after] of [
    ["first", second, secondAfterFirst],
    ["second", first, firstAfterSecond],
  ] as const) {
    if (isNothing(after) !== isNothing(alone)) {
      return { kind: isNothing(after) ? "stops" : "wakes", by };
    }
  }
  const isOff = Math.max(Math.abs(firstAfterSecond - first), Math.abs(secondAfterFirst - second));
  return { kind: isOff > muchOff * Math.max(first, second) ? "mixes" : "apart" };
}

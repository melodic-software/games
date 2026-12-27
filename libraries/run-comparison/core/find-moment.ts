import type { Effect } from "./compare.ts";

interface Recorded {
  readonly oldest: number;
  readonly newest: number;
  readonly length: number;
  readonly every: number;
  readonly most?: number;
}

export function beginnings({ oldest, newest, length, every, most = 200 }: Recorded): number[] {
  const last = Math.floor((newest - length) / every) * every;
  const first = Math.ceil(oldest / every) * every;
  const all: number[] = [];
  for (let from = last; from >= first; from -= every) {
    all.push(from);
  }
  const wide = Math.max(1, Math.round(length / every));
  const order = Array.from({ length: wide }, (_, shift) => shift).flatMap((shift) =>
    all.filter((_, index) => index % wide === shift),
  );
  return order.slice(0, most);
}

export interface Found {
  readonly from: number;
  readonly effect: Effect;
}

export function showsMore(one: Found, other: Found | undefined, leastGap: number): boolean {
  if (!other) {
    return true;
  }
  const [gap, otherGap] = [one.effect.widest.gap, other.effect.widest.gap];
  if (Math.max(gap, otherGap) >= leastGap) {
    return gap > otherGap;
  }
  return factGap(one.effect) > factGap(other.effect);
}

export const factGap = ({ most: { old, now } }: Effect): number =>
  Math.abs(Math.abs(now ?? 0) - Math.abs(old ?? 0));

export const isSeen = (effect: Effect, leastGap: number, leastFact = 0): boolean =>
  effect.widest.gap >= leastGap ||
  factGap(effect) > leastFact ||
  effect.onlyNew.length > 0 ||
  effect.onlyOld.length > 0;

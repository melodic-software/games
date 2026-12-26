import { apart, type Clip, type Happened, type Place, type Reading } from "./clip.ts";

interface Parted {
  readonly at: number;
  readonly event?: Happened;
  readonly isInNew: boolean;
}
interface Told {
  readonly old: number | undefined;
  readonly now: number | undefined;
}
export interface Effect {
  readonly old: readonly (Place | undefined)[];
  readonly now: readonly (Place | undefined)[];
  readonly parted: Parted | undefined;
  readonly widest: { readonly at: number; readonly gap: number };
  readonly most: Told;
  readonly mostBy: "most" | "apart";
  readonly onlyOld: readonly Happened[];
  readonly onlyNew: readonly Happened[];
  readonly isSame: boolean;
}

const sameGoal = 0.25;
const roundingError = 1e-9;

function onlyIn(first: readonly Happened[], second: readonly Happened[]): readonly Happened[] {
  const left = new Map<string, number>();
  const keyOf = ({ kind, thing }: Happened): string => `${kind} ${thing ?? ""}`;
  for (const event of second) {
    left.set(keyOf(event), (left.get(keyOf(event)) ?? 0) + 1);
  }
  return first.filter((event) => {
    const count = left.get(keyOf(event)) ?? 0;
    left.set(keyOf(event), count - 1);
    return count <= 0;
  });
}

function goalsPart<Moment>(
  old: Clip<Moment>,
  now: Clip<Moment>,
  { placeOf, aimOf }: Reading<Moment>,
): number | undefined {
  if (!aimOf) {
    return undefined;
  }
  const at = old.moments.findIndex((moment, index) => {
    const other = now.moments[index];
    const [aim, otherAim, place] = [aimOf(moment), other && aimOf(other), placeOf(moment)];
    return (
      aim &&
      otherAim &&
      place &&
      apart(aim, otherAim) > sameGoal * apart(aim, place) + roundingError
    );
  });
  return at < 0 ? undefined : at;
}

const sameAmount = 0.03;

const sizeOf = (fact: number | undefined): number => Math.abs(fact ?? 0);

function ownMost(facts: readonly (number | undefined)[]): number | undefined {
  const rises = facts.findIndex((fact, at) => at > 0 && sizeOf(fact) > sizeOf(facts[at - 1]));
  const own = rises < 0 ? facts.slice(-1) : facts.slice(rises);
  return own.reduce((most, fact) => (sizeOf(fact) > sizeOf(most) ? fact : most), own[0]);
}

function toldOf<Moment>(
  [old, now]: readonly [Clip<Moment>, Clip<Moment>],
  { factOf, isPeak = false }: Reading<Moment>,
  last: number,
): Pick<Effect, "most" | "mostBy"> {
  const [before, after] = [old, now].map(({ moments }) =>
    moments.slice(0, last + 1).map((moment) => factOf?.(moment)),
  ) as [(number | undefined)[], (number | undefined)[]];
  const gapAt = (at: number): number => Math.abs(sizeOf(before[at]) - sizeOf(after[at]));
  let widest = 0;
  before.forEach((_, at) => {
    widest = at < after.length && gapAt(at) > gapAt(widest) ? at : widest;
  });
  const inOneMoment = {
    most: { old: before[widest], now: after[widest] },
    mostBy: "apart",
  } as const;
  if (!isPeak) {
    return inOneMoment;
  }
  const most: Told = { old: ownMost(before), now: ownMost(after) };
  const larger = Math.max(sizeOf(most.old), sizeOf(most.now));
  const isTelling = Math.abs(sizeOf(most.old) - sizeOf(most.now)) > sameAmount * larger;
  return isTelling || gapAt(widest) === 0 ? { most, mostBy: "most" } : inOneMoment;
}

export function compare<Moment>(
  [old, now]: readonly [Clip<Moment>, Clip<Moment>],
  reading: Reading<Moment>,
  isMinor: (kind: string) => boolean = () => false,
): Effect {
  const [before, after] = [old.moments.map(reading.placeOf), now.moments.map(reading.placeOf)];
  const [onlyOld, onlyNew] = [
    onlyIn(old.happened, now.happened),
    onlyIn(now.happened, old.happened),
  ];
  const isOwn = ({ kind, thing }: Happened): boolean => thing === reading.thing && !isMinor(kind);
  const [event] = [...onlyOld, ...onlyNew].filter(isOwn).toSorted((a, b) => a.tick - b.tick);
  const goalsAt = goalsPart(old, now, reading) ?? Number.POSITIVE_INFINITY;
  const eventAt = event ? event.tick - old.from : Number.POSITIVE_INFINITY;
  const at = Math.min(goalsAt, eventAt);
  const isParted = Number.isFinite(at);
  let widest = { at: 0, gap: 0 };
  const last = Math.min(before.length - 1, after.length - 1, at);
  for (let index = 0; index <= last; index += 1) {
    const [one, other] = [before[index], after[index]];
    const gap = one && other ? apart(one, other) : 0;
    if (gap > widest.gap) {
      widest = { at: index, gap };
    }
  }
  return {
    old: before,
    now: after,
    parted: isParted
      ? {
          at,
          ...(eventAt <= goalsAt && event && { event }),
          isInNew: event !== undefined && onlyNew.includes(event),
        }
      : undefined,
    widest,
    ...toldOf([old, now], reading, at),
    onlyOld,
    onlyNew,
    isSame: old.end === now.end,
  };
}

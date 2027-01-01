export interface RelativeMotion<Body> {
  separationAt(body: Body, seconds: number): number;
  bearingAt(body: Body, seconds: number): number;
}

export interface ClosestApproach<Body> {
  readonly body: Body;
  readonly seconds: number;
  readonly separation: number;
  readonly bearing: number;
}

export interface PredictionSettings {
  readonly lookAheadSeconds: number;
  readonly stepSeconds: number;
  readonly separationMinimum: number;
  readonly bearingLeadSeconds: number;
}

export const defaultPredictionSettings: PredictionSettings = {
  lookAheadSeconds: 1.6,
  stepSeconds: 1 / 30,
  separationMinimum: 1.25,
  bearingLeadSeconds: 1 / 3,
};

interface Moment {
  readonly seconds: number;
  readonly separation: number;
}
type MomentAt = (seconds: number) => Moment;

const REFINEMENTS = 20;
const isContact = ({ separation }: Moment): boolean => separation <= 0;
const closerOf = (a: Moment, b: Moment): Moment => (b.separation < a.separation ? b : a);

export function predictClosestApproaches<Body>(
  bodies: readonly Body[],
  motion: RelativeMotion<Body>,
  settings: PredictionSettings = defaultPredictionSettings,
): readonly ClosestApproach<Body>[] {
  if (!(settings.stepSeconds > 0)) {
    throw new RangeError("stepSeconds must be greater than 0");
  }
  return bodies
    .flatMap((body) => {
      const { seconds, separation } = closestMoment(
        (at) => ({ seconds: at, separation: motion.separationAt(body, at) }),
        settings,
      );
      if (separation >= settings.separationMinimum) {
        return [];
      }
      const bearing = motion.bearingAt(body, Math.max(0, seconds - settings.bearingLeadSeconds));
      return [{ body, seconds, separation: Math.max(0, separation), bearing }];
    })
    .sort((a, b) => a.seconds - b.seconds);
}

function closestMoment(
  momentAt: MomentAt,
  { lookAheadSeconds, stepSeconds }: PredictionSettings,
): Moment {
  const steps = Math.ceil(lookAheadSeconds / stepSeconds);
  const sampleAt = (step: number): Moment =>
    momentAt(Math.min(step * stepSeconds, lookAheadSeconds));
  let before: Moment = { seconds: 0, separation: Number.POSITIVE_INFINITY };
  let sampled = sampleAt(0);
  let closest = sampled;
  for (let step = 0; step <= steps && !isContact(closest); step += 1) {
    const after = step < steps ? sampleAt(step + 1) : sampled;
    const isLocalMinimum =
      sampled.separation < before.separation && sampled.separation <= after.separation;
    if (isLocalMinimum || isContact(sampled)) {
      const lowest = minimumBetween(momentAt, sampled, before.seconds, after.seconds);
      closest = isContact(lowest)
        ? firstContact(momentAt, before.seconds, lowest)
        : closerOf(closest, lowest);
    }
    [before, sampled] = [sampled, after];
  }
  return closest;
}

function minimumBetween(momentAt: MomentAt, sampled: Moment, from: number, to: number): Moment {
  let [low, high, closest] = [from, to, sampled];
  for (let round = 0; round < REFINEMENTS; round += 1) {
    const third = (high - low) / 3;
    const [earlier, later] = [momentAt(low + third), momentAt(high - third)];
    if (later.separation < earlier.separation) {
      low = earlier.seconds;
    } else {
      high = later.seconds;
    }
    closest = closerOf(closest, closerOf(earlier, later));
  }
  return closest;
}

function firstContact(momentAt: MomentAt, from: number, known: Moment): Moment {
  let [apart, contact] = [from, known];
  for (let round = 0; round < REFINEMENTS; round += 1) {
    const middle = momentAt((apart + contact.seconds) / 2);
    if (isContact(middle)) {
      contact = middle;
    } else {
      apart = middle.seconds;
    }
  }
  return contact;
}

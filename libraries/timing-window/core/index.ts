const roundingErrorSeconds = 1e-9;

export interface TimingWindowSettings {
  readonly minimumHoldSeconds: number;
  readonly qualityThreshold: number;
  readonly gracePeriodSeconds: number;
}

export const defaultTimingWindowSettings: TimingWindowSettings = {
  minimumHoldSeconds: 0.25,
  qualityThreshold: 0.6,
  gracePeriodSeconds: 0.2,
};

export interface Hold {
  readonly heldSeconds: number;
  readonly progress: number;
  readonly secondsSinceReady: number | null;
}

export interface HoldInput {
  readonly isHeld: boolean;
  readonly quality: number;
  readonly elapsedSeconds: number;
}

export type Judgment = "early" | "perfect" | "late";

export interface HoldUpdate {
  readonly hold: Hold | null;
  readonly judgment?: Judgment;
}

const shareOf = (value: number, goal: number): number => (value >= goal ? 1 : value / goal);

function judge(
  secondsSinceReady: number | null,
  { gracePeriodSeconds }: TimingWindowSettings,
): Judgment {
  if (secondsSinceReady === null) {
    return "early";
  }
  return secondsSinceReady <= gracePeriodSeconds + roundingErrorSeconds ? "perfect" : "late";
}

function secondsSinceReadyAfter(hold: Hold | null, elapsedSeconds: number): number | null {
  const before = hold?.secondsSinceReady ?? null;
  return before === null ? null : before + elapsedSeconds;
}

function continueHold(
  hold: Hold | null,
  { quality, elapsedSeconds }: HoldInput,
  settings: TimingWindowSettings,
): Hold {
  const heldSeconds = (hold?.heldSeconds ?? 0) + elapsedSeconds;
  const readiness =
    shareOf(heldSeconds + roundingErrorSeconds, settings.minimumHoldSeconds) *
    shareOf(quality, settings.qualityThreshold);
  const secondsSinceReady = readiness === 1 ? 0 : secondsSinceReadyAfter(hold, elapsedSeconds);
  if (judge(secondsSinceReady, settings) === "perfect") {
    return { heldSeconds, progress: 1, secondsSinceReady };
  }
  const earlierProgress = hold && hold.progress < 1 ? hold.progress : 0;
  return { heldSeconds, progress: Math.max(earlierProgress, readiness), secondsSinceReady };
}

export function updateHold(
  hold: Hold | null,
  input: HoldInput,
  settings: TimingWindowSettings,
): HoldUpdate {
  if (input.isHeld) {
    return { hold: continueHold(hold, input, settings) };
  }
  return hold ? { hold: null, judgment: judge(hold.secondsSinceReady, settings) } : { hold: null };
}

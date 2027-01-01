export type Simulation<State, Input> = {
  start(seed: number): State;
  step(state: State, input: Input): State;
  isOver(state: State): boolean;
  score(state: State): number;
};

export type Policy<State, Input> = (state: State) => Input;

export type Play<State, Input> = {
  readonly createSkilledPolicy: (seed: number) => Policy<State, Input>;
  readonly released: Input;
  readonly pressed: Input;
};

export type Rhythm = {
  readonly periodTicks: number;
  readonly dutyCycle: number;
  readonly phase: number;
};

export type Settings = {
  readonly periodTicks: readonly number[];
  readonly dutyCycles: readonly number[];
  readonly phases: readonly number[];
  readonly seeds: readonly number[];
  readonly maxTicks: number;
  readonly maxRelativeScore: number;
};

export type Result =
  | { readonly verdict: "inconclusive"; readonly skilledMeanScore: number }
  | {
      readonly verdict: "pass" | "fail";
      readonly skilledMeanScore: number;
      readonly bestRhythm: Rhythm;
      readonly relativeScore: number;
    };

export const startingSettingsAt60Hz: Settings = {
  periodTicks: [12, 20, 30, 45, 60, 90, 120, 180],
  dutyCycles: [0.25, 0.5, 0.75],
  phases: [0, 0.5],
  seeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  maxTicks: 3600,
  maxRelativeScore: 0.8,
};

const neverPressed: Rhythm = { periodTicks: 1, dutyCycle: 0, phase: 0 };
const alwaysPressed: Rhythm = { periodTicks: 1, dutyCycle: 1, phase: 0 };

const rhythmsIn = ({ periodTicks, dutyCycles, phases }: Settings): Rhythm[] =>
  periodTicks.flatMap((period) =>
    dutyCycles.flatMap((dutyCycle) =>
      phases.map((phase) => ({ periodTicks: period, dutyCycle, phase })),
    ),
  );

function createOpenLoopPolicy<State, Input>(
  { periodTicks, dutyCycle, phase }: Rhythm,
  { released, pressed }: Play<State, Input>,
): Policy<State, Input> {
  const pulseTicks = Math.round(periodTicks * dutyCycle);
  let tick = Math.round(periodTicks * phase);
  return () => {
    const input = tick % periodTicks < pulseTicks ? pressed : released;
    tick += 1;
    return input;
  };
}

function scoreOf<State, Input>(
  simulation: Simulation<State, Input>,
  policy: Policy<State, Input>,
  seed: number,
  maxTicks: number,
): number {
  let state = simulation.start(seed);
  for (let tick = 0; tick < maxTicks && !simulation.isOver(state); tick += 1) {
    state = simulation.step(state, policy(state));
  }
  const score = simulation.score(state);
  if (!Number.isFinite(score)) {
    throw new RangeError(`The score with seed ${seed} is ${score}, which cannot be compared`);
  }
  return score;
}

export function checkDegenerateStrategies<State, Input>(
  simulation: Simulation<State, Input>,
  play: Play<State, Input>,
  settings: Settings,
): Result {
  const { seeds, maxTicks, maxRelativeScore } = settings;
  const meanScoreOf = (createPolicy: (seed: number) => Policy<State, Input>): number =>
    seeds.reduce((sum, seed) => sum + scoreOf(simulation, createPolicy(seed), seed, maxTicks), 0) /
    seeds.length;

  const skilledMeanScore = meanScoreOf(play.createSkilledPolicy);
  if (!(skilledMeanScore > 0)) {
    return { verdict: "inconclusive", skilledMeanScore };
  }
  let bestRhythm = neverPressed;
  let bestMeanScore = Number.NEGATIVE_INFINITY;
  for (const rhythm of [neverPressed, alwaysPressed, ...rhythmsIn(settings)]) {
    const meanScore = meanScoreOf(() => createOpenLoopPolicy(rhythm, play));
    if (meanScore > bestMeanScore) {
      bestRhythm = rhythm;
      bestMeanScore = meanScore;
    }
  }
  const relativeScore = bestMeanScore / skilledMeanScore;
  const verdict = relativeScore > maxRelativeScore ? "fail" : "pass";
  return { verdict, skilledMeanScore, bestRhythm, relativeScore };
}

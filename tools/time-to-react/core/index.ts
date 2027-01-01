export type Simulation<State, Input> = {
  start(seed: number): State;
  step(state: State, input: Input): State;
  isOver(state: State): boolean;
};

export type Hazard<State, Input> = {
  isVisible(state: State): boolean;
  isAvoided(state: State): boolean;
  readonly inputBeforeResponse: Input;
  readonly response: Input;
};

export type Settings = {
  readonly reactionTicks: number;
  readonly seeds: readonly number[];
  readonly maxTicks: number;
};

export type Outcome =
  "avoided" | "tooLate" | "neverVisible" | "avoidedWithoutResponse" | "unresolved";

export type Result = {
  readonly verdict: "pass" | "fail" | "inconclusive";
  readonly seeds: Readonly<Record<Outcome, readonly number[]>>;
};

export const startingSettingsAt60Hz: Settings = {
  reactionTicks: 30,
  seeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  maxTicks: 3600,
};

function outcomeOf<State, Input>(
  simulation: Simulation<State, Input>,
  hazard: Hazard<State, Input>,
  seed: number,
  { reactionTicks, maxTicks }: Pick<Settings, "reactionTicks" | "maxTicks">,
): Exclude<Outcome, "avoidedWithoutResponse"> {
  let state = simulation.start(seed);
  let tick = 0;
  while (!hazard.isVisible(state)) {
    if (simulation.isOver(state) || tick >= maxTicks) {
      return "neverVisible";
    }
    state = simulation.step(state, hazard.inputBeforeResponse);
    tick += 1;
  }
  const respondsAt = tick + reactionTicks;
  while (!hazard.isAvoided(state)) {
    if (simulation.isOver(state)) {
      return "tooLate";
    }
    if (tick >= maxTicks) {
      return "unresolved";
    }
    state = simulation.step(
      state,
      tick >= respondsAt ? hazard.response : hazard.inputBeforeResponse,
    );
    tick += 1;
  }
  return "avoided";
}

function outcomeAgainstControl<State, Input>(
  simulation: Simulation<State, Input>,
  hazard: Hazard<State, Input>,
  seed: number,
  { reactionTicks, maxTicks }: Settings,
): Outcome {
  const outcome = outcomeOf(simulation, hazard, seed, { reactionTicks, maxTicks });
  if (outcome !== "avoided") {
    return outcome;
  }
  const withoutResponse = { reactionTicks: Number.POSITIVE_INFINITY, maxTicks };
  const control = outcomeOf(simulation, hazard, seed, withoutResponse);
  if (control === "avoided") {
    return "avoidedWithoutResponse";
  }
  return control === "tooLate" ? "avoided" : control;
}

function verdictOn(seeds: Result["seeds"], trials: number): Result["verdict"] {
  if (seeds.tooLate.length > 0) {
    return "fail";
  }
  return trials > 0 && seeds.avoided.length === trials ? "pass" : "inconclusive";
}

export function checkTimeToReact<State, Input>(
  simulation: Simulation<State, Input>,
  hazard: Hazard<State, Input>,
  settings: Settings,
): Result {
  const seeds: Record<Outcome, number[]> = {
    avoided: [],
    tooLate: [],
    neverVisible: [],
    avoidedWithoutResponse: [],
    unresolved: [],
  };
  for (const seed of settings.seeds) {
    seeds[outcomeAgainstControl(simulation, hazard, seed, settings)].push(seed);
  }
  return { verdict: verdictOn(seeds, settings.seeds.length), seeds };
}

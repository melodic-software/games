import { type Answer, outcomeOf, type Press } from "./answer.ts";

export interface StartingSet {
  readonly pictures: readonly string[];
  readonly answer: Answer;
  /** When it was last answered, in milliseconds. */
  readonly at: number;
}
type Step = { readonly set: number } & (
  | { readonly press: Press }
  | { readonly ending: "none-left" | "skip" }
);

const stepsOf = ({ answer }: StartingSet, set: number): Step[] => [
  ...answer.presses.map((press) => ({ set, press })),
  ...(answer.ending ? [{ set, ending: answer.ending }] : []),
];

/** Every key pressed so far, in order. All the rest is worked out from that, so any number of steps can be undone. */
export function openSession(sets: readonly StartingSet[]) {
  let steps: Step[] = sets
    .map((set, index) => ({ at: set.at, steps: stepsOf(set, index) }))
    .sort((a, b) => a.at - b.at)
    .flatMap((set) => set.steps);

  function answerOf(set: number): Answer {
    const own = steps.filter((step) => step.set === set);
    return {
      presses: own.flatMap((step) => ("press" in step ? [step.press] : [])),
      ending: own.flatMap((step) => ("ending" in step ? [step.ending] : []))[0] ?? null,
    };
  }
  const stateOf = (set: number) => outcomeOf(sets[set]?.pictures ?? [], answerOf(set)).state;
  const firstOpen = (): number | undefined => {
    const open = sets.findIndex((_set, index) => stateOf(index) === "begun");
    return open < 0 ? undefined : open;
  };

  let current = firstOpen();
  function add(step: Step): number {
    steps.push(step);
    current = stateOf(step.set) === "begun" ? step.set : firstOpen();
    return step.set;
  }

  return {
    answerOf,
    current: () => current,
    answered: () => sets.filter((_set, index) => stateOf(index) !== "begun").length,
    press(press: Press): number | undefined {
      const isFree =
        current !== undefined &&
        sets[current]?.pictures.includes(press.picture) &&
        answerOf(current).presses.every(({ picture }) => picture !== press.picture);
      return isFree && current !== undefined ? add({ set: current, press }) : undefined;
    },
    end(ending: "none-left" | "skip"): number | undefined {
      return current === undefined ? undefined : add({ set: current, ending });
    },
    refuseFallen(set: number): number {
      steps.push({ set, ending: "none-left" });
      return set;
    },
    undo(): number | undefined {
      const undone = steps.pop();
      if (undone && stateOf(undone.set) !== "begun") {
        steps.pop();
      }
      current = undone?.set ?? current;
      return undone?.set;
    },
    askSkippedAgain(): number[] {
      const skipped = sets.flatMap((_set, index) => (stateOf(index) === "skipped" ? [index] : []));
      steps = steps.filter(({ set }) => !skipped.includes(set));
      current = firstOpen();
      return skipped;
    },
  };
}

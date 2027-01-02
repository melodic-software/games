import {
  addPlaces,
  type DesignAnswer,
  optionIn,
  optionsOf,
  type Place,
} from "../../core/answer.ts";

export type Edit = (answer: DesignAnswer) => void;
interface Step {
  readonly before: DesignAnswer;
  readonly at: Place;
}

const mostSteps = 100;

/** The answer as it stands, and the way back through the choices that led there. */
export function openSession(start: DesignAnswer, changed: (answer: DesignAnswer) => void) {
  let answer = start;
  const steps: Step[] = [];

  function take(next: DesignAnswer): void {
    answer = { ...next, changedAt: Math.max(Date.now(), answer.changedAt + 1) };
    changed(answer);
  }
  return {
    get now(): DesignAnswer {
      return answer;
    },
    choose(at: Place, edit: Edit): void {
      steps.push({ before: answer, at });
      steps.splice(0, steps.length - mostSteps);
      this.write(edit);
    },
    write(edit: Edit): void {
      const next = structuredClone(answer);
      next.isFinished = false;
      edit(next);
      take(next);
    },
    get canUndo(): boolean {
      return steps.length > 0;
    },
    undo(): Place | undefined {
      const step = steps.pop();
      if (step) {
        take(withWordsOf(step.before, answer));
      }
      return step?.at;
    },
  };
}

function withWordsOf(before: DesignAnswer, now: DesignAnswer): DesignAnswer {
  const back = structuredClone(before);
  back.words = now.words;
  back.isFinished = false;
  addPlaces(back, now);
  for (const question of back.questions) {
    for (const option of question.options) {
      const later = optionIn(now, { question: question.id, option: option.id });
      option.words = later?.words ?? option.words;
      option.keep = later?.keep ?? option.keep;
      option.wasPlayed ||= later?.wasPlayed ?? false;
      option.spots = later?.spots ?? option.spots;
    }
  }
  return back;
}

export const lastSpotIn = (answer: DesignAnswer): number =>
  Math.max(0, ...optionsOf(answer).flatMap(({ spots }) => spots.map(({ id }) => id)));

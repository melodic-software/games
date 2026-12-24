import { type LookAnswer, optionIn, optionsOf, type Place, type Spot } from "./answer.ts";

export type Edit = (answer: LookAnswer) => void;
interface Step {
  readonly before: LookAnswer;
  readonly at: Place;
}
export type Session = ReturnType<typeof openSession>;

const mostSteps = 100;

/** The answer as it stands, and the way back through the choices that led there. */
export function openSession(start: LookAnswer, changed: (answer: LookAnswer) => void) {
  let answer = start;
  const steps: Step[] = [];

  function take(next: LookAnswer): void {
    answer = { ...next, changedAt: Math.max(Date.now(), answer.changedAt + 1) };
    changed(answer);
  }
  return {
    get now(): LookAnswer {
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

function withWordsOf(before: LookAnswer, now: LookAnswer): LookAnswer {
  const back = structuredClone(before);
  back.words = now.words;
  back.isFinished = false;
  for (const question of back.questions) {
    for (const option of question.options) {
      const later = optionIn(now, { question: question.id, option: option.id });
      option.words = later?.words ?? option.words;
      option.keep = later?.keep ?? option.keep;
      option.wasPlayed ||= later?.wasPlayed ?? false;
      for (const spot of option.spots) {
        spot.words = later?.spots.find((one) => isSameSpot(one, spot))?.words ?? spot.words;
      }
    }
  }
  keepNewerSpots(back, now);
  return back;
}

const isSameSpot = (one: Spot, other: Spot): boolean =>
  one.id === other.id && one.file === other.file && String(one.point) === String(other.point);

export const lastSpotIn = (answer: LookAnswer): number =>
  Math.max(0, ...optionsOf(answer).flatMap(({ spots }) => spots.map(({ id }) => id)));

function keepNewerSpots(back: LookAnswer, now: LookAnswer): void {
  let last = lastSpotIn(back);
  for (const question of back.questions) {
    for (const option of question.options) {
      const later = optionIn(now, { question: question.id, option: option.id })?.spots ?? [];
      for (const spot of later.filter((one) => !option.spots.some((own) => isSameSpot(own, one)))) {
        last += 1;
        option.spots.push({ ...spot, id: last });
      }
    }
  }
}

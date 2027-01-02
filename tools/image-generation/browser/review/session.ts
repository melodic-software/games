import type { Judged, Judgment, RoundToJudge, Verdict } from "./messages.ts";
import { letterOf, word } from "./strings.ts";

interface Picture extends Judged {
  readonly letter: string;
  readonly shape: number;
  verdict: Verdict | undefined;
  note: string;
}
export interface Round extends RoundToJudge {
  readonly pictures: readonly Picture[];
  remark: string;
}
interface Step {
  readonly round: number;
  readonly letter?: string;
}
interface Before {
  readonly step: Step;
  readonly verdicts: readonly (Verdict | undefined)[];
}
type Next = { readonly step: Step } | "names" | undefined;

const isJudged = ({ verdict }: Picture): boolean => verdict !== undefined;

export const bestOf = ({ pictures }: Round): Picture | undefined =>
  pictures.find(({ verdict }) => verdict === "best");

/** Pictures to choose the best from, when a round is judged and has none. */
export function bestIsMissing({ pictures }: Round): readonly Picture[] {
  const isOpen = pictures.some(({ verdict }) => verdict === "best" || verdict === undefined);
  return isOpen ? [] : pictures.filter(({ verdict }) => verdict === "usable");
}

export const isFinished = (round: Round): boolean =>
  round.pictures.every(isJudged) && bestIsMissing(round).length === 0;

export const judgmentOf = ({ pictures, remark }: Round): Judgment => ({
  remark,
  pictures: pictures.map(({ mark, verdict, note }) => ({ mark, verdict, note })),
});

/** Where the person is in all rounds, and every verdict so far. */
export class Judging {
  readonly rounds: readonly Round[];
  /** What just happened, for the person. */
  notice: string | undefined;
  #step: Step;
  #rival: string | undefined;
  readonly #before: Before[] = [];
  readonly #listeners: (() => void)[] = [];
  readonly #edited: (round: Round) => void;

  constructor(given: readonly RoundToJudge[], edited: (round: Round) => void) {
    this.#edited = edited;
    this.rounds = given.map((round) => ({
      ...round,
      pictures: round.pictures.map(({ verdict, ...picture }, index) => ({
        ...picture,
        letter: letterOf(index),
        verdict,
      })),
    }));
    const open = this.rounds.findIndex((round) => !round.pictures.every(isJudged));
    this.#step = this.openStep(Math.max(0, open));
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  get step(): Step {
    return this.#step;
  }

  get round(): Round {
    return this.#roundAt(this.#step.round);
  }

  get picture(): Picture | undefined {
    return this.round.pictures.find(({ letter }) => letter === this.#step.letter);
  }

  /** The picture to compare with: the best so far, or the one that was looked at before. */
  get rival(): Picture | undefined {
    const others = this.round.pictures.filter(({ letter }) => letter !== this.#step.letter);
    return (
      others.find(({ verdict }) => verdict === "best") ??
      others.find(({ letter }) => letter === this.#rival) ??
      others[0]
    );
  }

  get left(): number {
    return this.rounds.flatMap(({ pictures }) => pictures).filter((one) => !isJudged(one)).length;
  }

  /** The first picture of a round that is not judged, or its end. */
  openStep(round: number): Step {
    const letter = this.rounds[round]?.pictures.find((one) => !isJudged(one))?.letter;
    return letter ? { round, letter } : { round };
  }

  /** Where Next leads. Undefined while something here is still to be said. */
  get next(): Next {
    const { round, letter } = this.#step;
    const isHereDone = letter ? this.picture?.verdict !== undefined : isFinished(this.round);
    if (!isHereDone) {
      return undefined;
    }
    if (letter) {
      return { step: this.openStep(round) };
    }
    const order = this.rounds.map((_, index) => (round + 1 + index) % this.rounds.length);
    const open = order.find((index) => !isFinished(this.#roundAt(index)));
    return open === undefined ? "names" : { step: this.openStep(open) };
  }

  go(step: Step): void {
    if (step.round !== this.#step.round) {
      this.#rival = undefined;
    } else if (step.letter !== this.#step.letter && this.#step.letter) {
      this.#rival = this.#step.letter;
    }
    this.notice = undefined;
    this.#step = step;
    this.#tell();
  }

  goLetter(letter: string | undefined): void {
    const isThere = !letter || this.round.pictures.some((one) => one.letter === letter);
    if (isThere) {
      this.go({ round: this.#step.round, ...(letter ? { letter } : {}) });
    }
  }

  goBy(steps: number): void {
    const letters = [...this.round.pictures.map(({ letter }) => letter), undefined];
    const place = letters.indexOf(this.#step.letter) + steps;
    this.goLetter(letters[(place + letters.length) % letters.length]);
  }

  judge(verdict: Verdict, letter = this.#step.letter): void {
    const { pictures } = this.round;
    const picture = pictures.find((one) => one.letter === letter);
    if (!picture) {
      return;
    }
    const former = pictures.find((one) => one !== picture && one.verdict === "best");
    this.#remember();
    this.notice = undefined;
    if (verdict === "best" && former) {
      former.verdict = "usable";
      this.notice = word("judge.onlyOneBest", { letter: former.letter });
    }
    picture.verdict = verdict;
    this.#edited(this.round);
    this.#tell();
  }

  get canRefuseAll(): boolean {
    return this.round.pictures.every(
      ({ verdict }) => verdict === undefined || verdict === "rejected",
    );
  }

  rejectAll(): void {
    if (this.canRefuseAll) {
      this.#remember();
      for (const picture of this.round.pictures) {
        picture.verdict = "rejected";
      }
      this.#edited(this.round);
      this.go({ round: this.#step.round });
    }
  }

  get canTakeBack(): boolean {
    return this.#before.length > 0;
  }

  takeBack(): void {
    const before = this.#before.pop();
    if (before) {
      const round = this.#roundAt(before.step.round);
      round.pictures.forEach((picture, index) => {
        picture.verdict = before.verdicts[index];
      });
      this.#edited(round);
      this.go(before.step);
      this.notice = word("judge.takenBack");
      this.#tell();
    }
  }

  write(words: string): void {
    const { picture, round } = this;
    if (picture) {
      picture.note = words;
    } else {
      round.remark = words;
    }
    this.#edited(round);
    this.#tell();
  }

  #roundAt(index: number): Round {
    return this.rounds[index] as Round;
  }

  #remember(): void {
    const verdicts = this.round.pictures.map(({ verdict }) => verdict);
    this.#before.push({ step: this.#step, verdicts });
  }

  #tell(): void {
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

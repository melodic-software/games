import {
  type AnsweredOption,
  hasBegun,
  optionIn,
  type Place,
  type Verdict,
} from "../../core/answer.ts";
import type { PlacedOption } from "../../core/plan.ts";
import type { Edit, openSession } from "./session.ts";

interface Given {
  readonly session: ReturnType<typeof openSession>;
  readonly now: () => PlacedOption;
  readonly changed: () => void;
}

const inOption =
  (place: Place, change: (own: AnsweredOption) => void): Edit =>
  (answer) => {
    const own = optionIn(answer, place);
    if (own) {
      change(own);
    }
  };

/** What a person can say about the option that is seen. A choice can be undone, and words are only written. */
export function openAnswering({ session, now, changed }: Given) {
  function edit(change: Edit): void {
    const hadBegun = hasBegun(session.now);
    session.write(change);
    if (hasBegun(session.now) !== hadBegun) {
      changed();
    }
  }
  const write = (change: (own: AnsweredOption) => void): void =>
    edit(inOption(now().place, change));
  function decide(edit: Edit): void {
    session.choose(now().place, edit);
    changed();
  }
  return {
    edit,
    choose(verdict: Verdict): void {
      const { option, place } = now();
      if (!option.isToday && optionIn(session.now, place)?.verdict !== verdict) {
        decide(inOption(place, (own) => Object.assign(own, { verdict })));
      }
    },
    write: (words: string): void => write((own) => Object.assign(own, { words })),
    keep: (keep: string): void => write((own) => Object.assign(own, { keep })),
    notePlayed(): void {
      if (!optionIn(session.now, now().place)?.wasPlayed) {
        write((own) => Object.assign(own, { wasPlayed: true }));
      }
    },
  };
}

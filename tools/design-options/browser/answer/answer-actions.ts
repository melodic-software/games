import {
  type AnsweredOption,
  hasBegun,
  type Meaning,
  optionIn,
  type Spot,
  type Verdict,
} from "../../core/answer.ts";
import type { PlacedOption } from "../../core/plan.ts";
import {
  dropSilentSpot,
  hasSilentSpot,
  inOption,
  removeSpot,
  turnMeaning,
  writeAtSpot,
} from "./edits.ts";
import { type Edit, lastSpotIn, type openSession } from "./session.ts";

interface Given {
  readonly session: ReturnType<typeof openSession>;
  readonly now: () => PlacedOption;
  readonly changed: () => void;
}
type NewSpot = Pick<Spot, "file" | "shows" | "point"> & { readonly seconds?: number | undefined };

/** What a person can say about the option that is seen. A choice can be undone, and words are only written. */
export function openAnswering({ session, now, changed }: Given) {
  function write(change: (own: AnsweredOption) => void): void {
    const hadBegun = hasBegun(session.now);
    session.write(inOption(now().place, change));
    if (hasBegun(session.now) !== hadBegun) {
      changed();
    }
  }
  function decide(edit: Edit): void {
    session.choose(now().place, edit);
    changed();
  }
  return {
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
    mark({ seconds, ...spot }: NewSpot): number {
      const id = lastSpotIn(session.now) + 1;
      const isInTime = seconds !== undefined && { seconds };
      write((own) => own.spots.push({ id, ...spot, ...isInTime, means: null, words: "" }));
      changed();
      return id;
    },
    writeAtSpot: (id: number, words: string): void => session.write(writeAtSpot(id, words)),
    meanAtSpot: (id: number, meaning: Meaning): void => decide(turnMeaning(id, meaning)),
    removeSpot: (id: number): void => decide(removeSpot(id)),
    leaveSpot(id: number): void {
      if (hasSilentSpot(session.now, id)) {
        session.write(dropSilentSpot(id));
      }
      changed();
    },
  };
}

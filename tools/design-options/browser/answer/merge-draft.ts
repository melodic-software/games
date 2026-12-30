import {
  type AnsweredOption,
  addPlaces,
  type DesignAnswer,
  isSaid,
  optionIn,
  type Spot,
} from "../../core/answer.ts";
import { word } from "../strings.ts";
import { spokenAt } from "./answer-text.ts";
import { lastSpotIn } from "./session.ts";

/** An answer that this browser kept, because the file did not get it. */
export interface Draft {
  /** The states of the file that this draft was written on, by the time of their last change. */
  readonly knows: readonly number[];
  readonly answer: DesignAnswer;
}
/** One thing in a draft that the file does not have. */
export interface Unsaved {
  readonly where: string;
  readonly said: string;
  /** What the file has in that place, or nothing. */
  readonly saved: string;
}

const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
const sentencesOf = (words: string): string[] =>
  Array.from(sentences.segment(words), ({ segment }) => segment.trim()).filter(Boolean);

function isIn(some: string, all: string): boolean {
  const [part, whole] = [sentencesOf(some), sentencesOf(all)];
  return (
    part.length === 0 ||
    whole.some((_, from) => part.every((one, index) => whole[from + index] === one))
  );
}

function bothOf(saved: string, unsaved: string): string {
  if (isIn(unsaved, saved)) {
    return saved;
  }
  return isIn(saved, unsaved) ? unsaved : `${saved.trimEnd()}\n${unsaved}`;
}

const isSameSpot = (one: Spot, other: Spot): boolean =>
  one.file === other.file && one.point.join() === other.point.join();

function unsavedOf(draft: AnsweredOption, saved: AnsweredOption | undefined): Unsaved[] {
  const { name, verdict } = draft;
  const found: Unsaved[] = [];
  const compare = (where: string, said: string, before = ""): void => {
    if (!isIn(said, before)) {
      found.push({ where, said, saved: before });
    }
  };
  if (verdict && verdict !== saved?.verdict) {
    found.push({
      where: word("draft.answer", { name }),
      said: word(`verdict.${verdict}`),
      saved: saved?.verdict ? word(`verdict.${saved.verdict}`) : "",
    });
  }
  compare(name, draft.words, saved?.words);
  compare(word("draft.keep", { name }), draft.keep, saved?.keep);
  for (const spot of draft.spots.filter(isSaid)) {
    const same = saved?.spots.find((one) => isSameSpot(one, spot));
    const isOther = spot.means !== null && spot.means !== same?.means;
    if (isOther || !isIn(spot.words, same?.words ?? "")) {
      found.push({
        where: word("draft.spot", { name, shows: spot.shows }),
        said: spokenAt(spot),
        saved: same ? spokenAt(same) : "",
      });
    }
  }
  return found;
}

/** Everything a draft says that the saved answer does not say. */
export function unsavedIn(draft: DesignAnswer, saved: DesignAnswer): Unsaved[] {
  const options = draft.questions.flatMap(({ id, options: every }) =>
    every.flatMap((own) => unsavedOf(own, optionIn(saved, { question: id, option: own.id }))),
  );
  const isNew = !isIn(draft.words, saved.words);
  const round = { where: word("draft.round"), said: draft.words, saved: saved.words };
  return isNew ? [...options, round] : options;
}

/** Puts a draft into the saved answer. Saved words stay, and the words of the draft stand below them. */
export function takeDraft(draft: DesignAnswer, saved: DesignAnswer): DesignAnswer {
  const answer = structuredClone(saved);
  addPlaces(answer, draft);
  let last = lastSpotIn(answer);

  function takeSpot(own: AnsweredOption, spot: Spot): void {
    const same = own.spots.find((one) => isSameSpot(one, spot));
    if (same) {
      same.words = bothOf(same.words, spot.words);
      same.means = spot.means ?? same.means;
    } else {
      last += 1;
      own.spots.push({ ...spot, id: last });
    }
  }
  for (const { id, options } of answer.questions) {
    for (const own of options) {
      const from = optionIn(draft, { question: id, option: own.id });
      if (from) {
        own.verdict = from.verdict ?? own.verdict;
        own.words = bothOf(own.words, from.words);
        own.keep = bothOf(own.keep, from.keep);
        own.wasPlayed ||= from.wasPlayed;
        for (const spot of from.spots.filter(isSaid)) {
          takeSpot(own, spot);
        }
      }
    }
  }
  answer.words = bothOf(answer.words, draft.words);
  answer.isFinished = false;
  return answer;
}

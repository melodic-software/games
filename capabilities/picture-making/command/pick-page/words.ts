import { wordsFrom } from "@melodic-software/words";

import type { Subject, Verdict } from "./messages.ts";
import en from "./words/en.json" with { type: "json" };

export const word = wordsFrom({ en }, { folder: "pick-page/words" });

export const verdictWords: Readonly<Record<Verdict, string>> = {
  best: word("verdict.best"),
  usable: word("verdict.usable"),
  no: word("verdict.no"),
};

export const roundWords = ({ kindInWords, subject, number }: Subject): string =>
  word(number === 1 ? "round.first" : "round.later", { kind: kindInWords, subject, number });

/** Pictures have letters, because a number would look like a rank. */
export const letterOf = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);

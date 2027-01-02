import type { IconName } from "@melodic-software/design-system";
import { wordsFrom } from "@melodic-software/localization";

import type { Subject, Verdict } from "./messages.ts";
import en from "./review.en.json" with { type: "json" };

export const word = wordsFrom({ en }, { folder: "browser/review" });

export const verdictIcons = {
  best: "best",
  usable: "usable",
  rejected: "no",
} as const satisfies Readonly<Record<Verdict, IconName>>;
export const verdictWords: Readonly<Record<Verdict, string>> = {
  best: word("verdict.best"),
  usable: word("verdict.usable"),
  rejected: word("verdict.rejected"),
};

export const roundWords = ({ kindInWords, subject, number }: Subject): string =>
  word(number === 1 ? "round.first" : "round.later", { kind: kindInWords, subject, number });

/** Pictures have letters, because a number would look like a rank. */
export const letterOf = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);

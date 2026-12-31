import { placed } from "../mistake.ts";
import type { RequestKind } from "./kind.ts";
import { nothingChosen, repeatedOptions, whyNeedIsUnmet, whyNoOption } from "./options.ts";
import { hasOwnWords } from "./own-words.ts";

export const one: RequestKind<"one"> = {
  mistakes: ({ of, suggest }) => [
    ...repeatedOptions(of),
    ...placed("suggest.answer", suggest && whyNoOption(of, suggest.answer)),
  ],
  whyNotAnswered({ of }, given) {
    if (given.answer === undefined) {
      return hasOwnWords(given) ? undefined : nothingChosen(of);
    }
    return whyNoOption(of, given.answer) ?? whyNeedIsUnmet(of, [String(given.answer)], given);
  },
};

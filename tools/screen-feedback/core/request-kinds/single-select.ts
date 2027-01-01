import { placed } from "../mistake.ts";
import type { RequestKind } from "./kind.ts";
import { nothingChosen, repeatedOptions, whyNeedIsUnmet, whyNoOption } from "./options.ts";
import { hasOwnWords } from "./own-words.ts";

export const singleSelect: RequestKind<"single-select"> = {
  mistakes: ({ options, suggestion }) => [
    ...repeatedOptions(options),
    ...placed("suggestion.answer", suggestion && whyNoOption(options, suggestion.answer)),
  ],
  whyNotAnswered({ options }, given) {
    if (given.answer === undefined) {
      return hasOwnWords(given) ? undefined : nothingChosen(options);
    }
    return (
      whyNoOption(options, given.answer) ?? whyNeedIsUnmet(options, [String(given.answer)], given)
    );
  },
};

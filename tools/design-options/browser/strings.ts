import { wordsFrom } from "@melodic-software/localization";

import en from "./design-options.en.json" with { type: "json" };

/** The words of this page. The events use them as well, so both say the same. */
export const word = wordsFrom({ en }, { folder: "design-rounds/words" });

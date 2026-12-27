import { wordsFrom } from "@melodic-software/localization";

import en from "./design-options.en.json" with { type: "json" };

/** The words of this page. The news uses them as well, so both say the same. */
export const word = wordsFrom({ en }, { folder: "look-rounds/words" });

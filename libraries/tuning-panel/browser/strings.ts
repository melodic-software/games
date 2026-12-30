import { wordsFrom } from "@melodic-software/localization";

import en from "./tuning-panel.en.json" with { type: "json" };

/** The words of the panel itself. The words of the values come with their list. */
export const word = wordsFrom({ en }, { folder: "value-panel/words" });

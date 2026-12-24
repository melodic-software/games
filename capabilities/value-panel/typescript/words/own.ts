import { wordsFrom } from "@melodic-software/words";

import en from "./en.json" with { type: "json" };

/** The words of the panel itself. The words of the values come with their list. */
export const word = wordsFrom({ en }, { folder: "value-panel/words" });

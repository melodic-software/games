import { wordsFrom } from "@melodic-software/words";

import en from "./en.json" with { type: "json" };

/** The words of the parts themselves. Another language is one more file beside en.json. */
export const word = wordsFrom({ en }, { folder: "screen-parts/words" });

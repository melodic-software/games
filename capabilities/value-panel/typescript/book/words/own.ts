import { wordsFrom } from "@melodic-software/words";

import en from "./en.json" with { type: "json" };

/** How values, sets and changes are written out, wherever they are shown. */
export const word = wordsFrom({ en }, { folder: "value-panel/book/words" });

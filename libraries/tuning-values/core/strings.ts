import { wordsFrom } from "@melodic-software/localization";

import en from "./tuning-values.en.json" with { type: "json" };

/** How values, sets and changes are written out, wherever they are shown. */
export const word = wordsFrom({ en }, { folder: "value-panel/book/words" });

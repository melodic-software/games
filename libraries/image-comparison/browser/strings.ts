import { wordsFrom } from "@melodic-software/localization";

import en from "./image-comparison.en.json" with { type: "json" };

/** The words of the table and its lenses. */
export const word = wordsFrom({ en }, { folder: "picture-table/words" });

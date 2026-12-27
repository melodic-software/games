import { wordsFrom } from "@melodic-software/localization";

import en from "./design-system.en.json" with { type: "json" };

/** The words of the parts themselves. Another language is one more file beside design-system.en.json. */
export const word = wordsFrom({ en }, { folder: "screen-parts/words" });

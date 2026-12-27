import { wordsFrom } from "@melodic-software/localization";

import en from "./message-composer.en.json" with { type: "json" };

export const word = wordsFrom({ en }, { folder: "writing-box/words" });

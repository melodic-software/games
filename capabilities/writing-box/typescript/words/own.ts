import { wordsFrom } from "@melodic-software/words";

import en from "./en.json" with { type: "json" };

export const word = wordsFrom({ en }, { folder: "writing-box/words" });

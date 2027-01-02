import type { Page } from "playwright-core";

import { hiddenWords } from "./small-round.ts";
import type { PracticeRound } from "./temporary-round.ts";

export const preferencesIn = (round: PracticeRound) =>
  round.answer()?.comparisons?.map(({ preference }) => preference);

export const allOnPage = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const screens = [...document.querySelectorAll("[data-screen]")];
    const inside = screens.map(({ shadowRoot }) => shadowRoot?.innerHTML ?? "");
    const fields = screens.flatMap(({ shadowRoot }) =>
      [...(shadowRoot?.querySelectorAll("textarea") ?? [])].map(({ value }) => value),
    );
    const kept = [localStorage, sessionStorage].map((storage) => JSON.stringify({ ...storage }));
    const loaded = performance.getEntriesByType("resource").map(({ name }) => name);
    const page = [document.title, document.cookie, document.documentElement.outerHTML];
    return [...page, ...inside, ...fields, ...kept, ...loaded].join("\n");
  });
export const leaksIn = (text: string): string[] =>
  hiddenWords.filter((word) => text.includes(word));

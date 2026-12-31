import { NotSet, type SettingsPlace } from "../../core/open-settings.ts";
import { type Given, isRecord, type Layer, withChanges } from "../../core/settings.ts";
import { readTheme, textOfTheme } from "../../core/theme-file.ts";

const key = "screen-feedback";
const keyOfThemes = "screen-feedback-themes";

interface Found<Kind> {
  readonly found?: Kind;
  readonly mistakes: readonly string[];
}
function readKey<Kind>(name: string, isRight: (found: unknown) => found is Kind): Found<Kind> {
  try {
    const text = localStorage.getItem(name);
    if (text === null) {
      return { mistakes: [] };
    }
    const found: unknown = JSON.parse(text);
    return isRight(found)
      ? { found, mistakes: [] }
      : { mistakes: [`"${name}" in this browser has another form, so nothing in it holds.`] };
  } catch (error) {
    return { mistakes: [`"${name}" in this browser: ${(error as Error).message}`] };
  }
}
const areTexts = (found: unknown): found is readonly string[] =>
  Array.isArray(found) && found.every((one) => typeof one === "string");

function refuseRepository(layer: Layer): void {
  if (layer === "repository") {
    throw new NotSet("What counts for everybody stands in the script tag of the page.");
  }
}
const nameIn = (text: string): string | undefined => readTheme(text, keyOfThemes).theme?.name;
function keepTexts(name: string, ...more: readonly string[]): void {
  const { found = [] } = readKey(keyOfThemes, areTexts);
  const others = found.filter((text) => nameIn(text) !== name);
  localStorage.setItem(keyOfThemes, JSON.stringify([...others, ...more]));
}

export const localSettings = (repository: Given): SettingsPlace => ({
  read() {
    const person = readKey(key, isRecord);
    const texts = readKey(keyOfThemes, areTexts);
    const themes = (texts.found ?? []).map((text, at) =>
      readTheme(text, `"${keyOfThemes}" in this browser, number ${at + 1}`),
    );
    return {
      given: { repository, person: person.found ?? {} },
      themes: themes.flatMap(({ theme }) => (theme ? [{ ...theme, from: "person" }] : [])),
      mistakes: [
        ...person.mistakes,
        ...texts.mistakes,
        ...themes.flatMap(({ mistakes = [] }) => mistakes),
      ],
    };
  },
  keep(layer, changes) {
    refuseRepository(layer);
    const { found = {} } = readKey(key, isRecord);
    localStorage.setItem(key, JSON.stringify(withChanges(found, changes)));
  },
  keepTheme(layer, theme) {
    refuseRepository(layer);
    keepTexts(theme.name, textOfTheme(theme));
  },
  dropTheme(layer, name) {
    refuseRepository(layer);
    keepTexts(name);
  },
});
export const onSettingsElsewhere = (hear: () => void): void =>
  addEventListener("storage", (event) => [key, keyOfThemes, null].includes(event.key) && hear());

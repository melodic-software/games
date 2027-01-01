import { lookNames } from "./look-rules.ts";
import { readyMade, type Theme } from "./ready-made.ts";
import { Refused } from "./refused.ts";
import {
  differing,
  type Given,
  type GivenBy,
  type Layer,
  layers,
  mistakeIn,
  mistakesIn,
  type OwnTheme,
  resolve,
  type Said,
  type Settings,
  type Values,
  valuesAtStart,
} from "./settings.ts";
import { freeName, mistakeInName, mistakesInTheme, readTheme } from "./theme-file.ts";

export interface SettingsPlace {
  read(): Said & { readonly mistakes: readonly string[] };
  keep(layer: Layer, changes: Given): void;
  keepTheme(layer: Layer, theme: Theme): void;
  dropTheme(layer: Layer, name: string): void;
}

export class NotSet extends Refused {
  constructor(mistake: string) {
    super("not-set", mistake);
    this.message = mistake;
  }
}

function refuse(mistake: string | undefined): void {
  if (mistake) {
    throw new NotSet(mistake);
  }
}

function seenBy(layer: Layer, { given, themes }: Said): Settings {
  const below = layers.slice(0, layers.indexOf(layer) + 1);
  return resolve({
    given: Object.fromEntries(below.map((one) => [one, given[one] ?? {}])),
    themes: themes.filter(({ from }) => below.includes(from)),
  });
}
const givenAfter = ({ given }: Said, layer: Layer, changes: Given): GivenBy => ({
  ...given,
  [layer]: { ...given[layer], ...changes },
});
const isSame =
  (layer: Layer, name: string) =>
  (theme: OwnTheme): boolean =>
    theme.from === layer && theme.name === name;
const themesWithout = ({ themes }: Said, layer: Layer, name: string): OwnTheme[] =>
  themes.filter((theme) => !isSame(layer, name)(theme));
const lookTakenBack = (said: Said, layer: Layer): Given => {
  const { from } = seenBy(layer, said);
  return Object.fromEntries(
    lookNames.filter((name) => from[name] === layer).map((name) => [name, undefined]),
  );
};

interface Wanted {
  readonly theme: Theme;
  readonly look: Values;
  readonly choice?: string | undefined;
}
function toShow(said: Said, layer: Layer, wanted: Wanted): Given {
  const { theme, look } = wanted;
  const { name } = theme;
  const changes = {
    ...lookTakenBack(said, layer),
    theme: "choice" in wanted ? wanted.choice : name,
  };
  const { now } = seenBy(layer, {
    given: givenAfter(said, layer, changes),
    themes: [...themesWithout(said, layer, name), { ...theme, from: layer }],
  });
  const missing = lookNames.filter((one) => now[one] !== look[one]);
  return { ...changes, ...Object.fromEntries(missing.map((one) => [one, look[one]])) };
}

export function openSettings(place: SettingsPlace) {
  const listeners = new Set<() => void>();
  let { mistakes, ...said } = place.read();
  let settings = resolve(said);

  function readAgain(): void {
    ({ mistakes, ...said } = place.read());
    const next = resolve(said);
    if (JSON.stringify(next) !== JSON.stringify(settings)) {
      settings = next;
      for (const listener of listeners) {
        listener();
      }
    }
  }
  function asOneChange<Result>(act: () => Result): Result {
    ({ mistakes, ...said } = place.read());
    try {
      return act();
    } finally {
      readAgain();
    }
  }

  function ownTheme(layer: Layer, name: string): Theme {
    const theme = said.themes.find(isSame(layer, name));
    if (!theme) {
      throw new NotSet(`There is no theme "${name}" that belongs to the ${layer}.`);
    }
    return theme;
  }
  function keepBoth(layer: Layer, theme: Theme, changes: Given): void {
    const before = said.themes.find(isSame(layer, theme.name));
    place.keepTheme(layer, theme);
    try {
      place.keep(layer, changes);
    } catch (error) {
      if (before) {
        place.keepTheme(layer, before);
      } else {
        place.dropTheme(layer, theme.name);
      }
      throw error;
    }
  }
  function chooseTheme(
    layer: Layer,
    choice: unknown,
    themesLeft = said.themes,
  ): string | undefined {
    const { now } = seenBy(layer, said);
    const lookAfter = (changes: Given, themes = said.themes): Values =>
      seenBy(layer, { given: givenAfter(said, layer, changes), themes }).now;
    if (lookAfter({ theme: choice }, themesLeft).theme === now.theme) {
      place.keep(layer, { theme: choice });
      return undefined;
    }
    const takenBack = lookTakenBack(said, layer);
    const changes = { ...takenBack, theme: choice };
    const plain = lookAfter(takenBack);
    if (lookNames.every((name) => plain[name] === now[name])) {
      place.keep(layer, changes);
      return undefined;
    }
    const name = freeName(`${now.theme} changed`, resolve(said).themes);
    keepBoth(layer, { name, values: differing(now) }, changes);
    return name;
  }

  return {
    now: (): Settings => settings,
    mistakes: (): readonly string[] => [...mistakes, ...mistakesIn(said)],
    onChange: (listener: () => void): void => void listeners.add(listener),
    readAgain,
    set: (layer: Layer, name: string, value: unknown): string | undefined =>
      asOneChange(() => {
        const { themes } = seenBy(layer, said);
        refuse(value === undefined ? undefined : mistakeIn(name, value, themes));
        if (name === "theme") {
          return chooseTheme(layer, value);
        }
        place.keep(layer, { [name]: value });
        return undefined;
      }),
    saveTheme: (layer: Layer, name: string): void =>
      asOneChange(() => {
        refuse(mistakeInName(name));
        const { now: look } = seenBy(layer, said);
        const theme = { name, values: differing(look) };
        keepBoth(layer, theme, toShow(said, layer, { theme, look }));
      }),
    keepTheme: (layer: Layer, theme: Theme): void =>
      asOneChange(() => {
        refuse(mistakesInTheme(theme).join(" "));
        place.keepTheme(layer, theme);
      }),
    importTheme: (layer: Layer, text: string, from: string): string =>
      asOneChange(() => {
        const { theme, mistakes: inText } = readTheme(text, from);
        if (!theme) {
          throw new NotSet(inText.join(" "));
        }
        const name = freeName(theme.name, resolve(said).themes);
        place.keepTheme(layer, { ...theme, name });
        return name;
      }),
    renameTheme: (layer: Layer, name: string, wished: string): string =>
      asOneChange(() => {
        const theme = ownTheme(layer, name);
        refuse(mistakeInName(wished));
        if (wished === name) {
          return name;
        }
        const next = freeName(wished, [...readyMade, ...themesWithout(said, layer, name)]);
        const renamed = { ...theme, name: next };
        if (said.given[layer]?.theme === name) {
          keepBoth(layer, renamed, { theme: next });
        } else {
          place.keepTheme(layer, renamed);
        }
        place.dropTheme(layer, name);
        return next;
      }),
    dropTheme: (layer: Layer, name: string): string | undefined =>
      asOneChange(() => {
        ownTheme(layer, name);
        const themes = themesWithout(said, layer, name);
        const isLeft = seenBy(layer, { ...said, themes }).themes.some((one) => one.name === name);
        const isChosen = said.given[layer]?.theme === name;
        const kept = isChosen && !isLeft ? chooseTheme(layer, undefined, themes) : undefined;
        place.dropTheme(layer, name);
        return kept;
      }),
    wearLook: (layer: Layer, { name, values }: Theme): void =>
      asOneChange(() => {
        refuse(mistakesInTheme({ name, values }).join(" "));
        const { now, themes } = seenBy(layer, said);
        const named = (wished: string): Theme | undefined =>
          themes.find((one) => one.name === wished);
        const theme = named(name) ?? named(now.theme);
        if (!theme) {
          throw new NotSet(`There is no theme "${name}".`);
        }
        const given = givenAfter(said, layer, { ...lookTakenBack(said, layer), theme: undefined });
        const isThereAnyway = seenBy(layer, { ...said, given }).now.theme === theme.name;
        const choice = isThereAnyway ? undefined : theme.name;
        place.keep(
          layer,
          toShow(said, layer, { theme, look: { ...valuesAtStart, ...values }, choice }),
        );
      }),
    giveLook: (): void =>
      asOneChange(() => {
        const { now: look, themes } = resolve(said);
        const theme = themes.find(({ name }) => name === look.theme);
        if (!theme) {
          throw new NotSet(`There is no theme "${look.theme}".`);
        }
        const changes = toShow(said, "repository", { theme, look });
        if (theme.from === "user") {
          keepBoth("repository", theme, changes);
        } else {
          place.keep("repository", changes);
        }
      }),
  };
}
export type OpenSettings = ReturnType<typeof openSettings>;

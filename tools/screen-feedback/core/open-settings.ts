import {
  type GivenBy,
  type Layer,
  mistakeIn,
  mistakesIn,
  resolve,
  type Settings,
} from "./settings.ts";

/** Where settings are kept. They outlive every session. */
export interface SettingsPlace {
  read(): { readonly given: GivenBy; readonly mistakes: readonly string[] };
  /** Undefined takes the entry out. */
  keep(layer: Layer, name: string, value: unknown): void;
}

/** Nothing was changed. The message says why, for whoever asked. */
export class NotSet extends Error {}

export function openSettings(place: SettingsPlace) {
  const listeners = new Set<() => void>();
  let { given, mistakes } = place.read();
  let settings = resolve(given);

  function readAgain(): void {
    ({ given, mistakes } = place.read());
    const next = resolve(given);
    // Why: a file that this program writes itself is heard of a second time.
    if (JSON.stringify(next) !== JSON.stringify(settings)) {
      settings = next;
      for (const listener of listeners) {
        listener();
      }
    }
  }

  return {
    now: (): Settings => settings,
    mistakes: (): readonly string[] => [...mistakes, ...mistakesIn(given)],
    onChange: (listener: () => void): void => void listeners.add(listener),
    readAgain,
    set(layer: Layer, name: string, value: unknown): void {
      const mistake = value === undefined ? undefined : mistakeIn(name, value);
      if (mistake) {
        throw new NotSet(mistake);
      }
      place.keep(layer, name, value);
      readAgain();
    },
  };
}
export type OpenSettings = ReturnType<typeof openSettings>;

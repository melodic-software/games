import {
  type Given,
  type GivenBy,
  type Layer,
  mistakeIn,
  mistakesIn,
  resolve,
  type Settings,
} from "./settings.ts";

/** Where settings are kept that outlive a session. */
export type KeptLayer = Extract<Layer, "repository" | "person">;
export interface SettingsPlace {
  read(): { readonly given: GivenBy; readonly mistakes: readonly string[] };
  /** Undefined takes the entry out. */
  keep(layer: KeptLayer, name: string, value: unknown): void;
}
export type SetIn = KeptLayer | "session";

/** Nothing was changed. The message says why, for whoever asked. */
export class NotSet extends Error {}

/** Holds what everybody said, except the page: each tab has a page of its own. */
export function openSettings(place: SettingsPlace) {
  const listeners = new Set<() => void>();
  let { given, mistakes } = place.read();
  let session: Given = {};

  function tell(): void {
    for (const listener of listeners) {
      listener();
    }
  }
  function readAgain(): void {
    ({ given, mistakes } = place.read());
    tell();
  }

  return {
    with: (page: Given): Settings => resolve({ ...given, page, session }),
    mistakesWith: (page: Given): readonly string[] => [
      ...mistakes,
      ...mistakesIn({ ...given, page }),
    ],
    onChange: (listener: () => void): void => void listeners.add(listener),
    readAgain,
    set(layer: SetIn, name: string, value: unknown): void {
      const mistake = value === undefined ? undefined : mistakeIn(name, value);
      if (mistake) {
        throw new NotSet(mistake);
      }
      if (layer !== "session") {
        place.keep(layer, name, value);
      }
      if (layer !== "repository") {
        // Why: what a person presses has an effect, also after an agent tried something out.
        const { [name]: _before, ...others } = session;
        session =
          layer === "session" && value !== undefined ? { ...others, [name]: value } : others;
      }
      readAgain();
    },
  };
}
export type OpenSettings = ReturnType<typeof openSettings>;

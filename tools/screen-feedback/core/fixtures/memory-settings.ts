import type { SettingsPlace } from "../open-settings.ts";
import { type Given, type Layer, type OwnTheme, withChanges } from "../settings.ts";

export function memorySettings(): SettingsPlace {
  const given: Partial<Record<Layer, Given>> = {};
  let themes: readonly OwnTheme[] = [];
  const others = (layer: Layer, name: string): OwnTheme[] =>
    themes.filter((theme) => theme.from !== layer || theme.name !== name);
  return {
    read: () => ({ given: { ...given }, themes, mistakes: [] }),
    keep(layer, changes) {
      given[layer] = withChanges(given[layer] ?? {}, changes);
    },
    keepTheme(layer, { name, values }) {
      themes = [...others(layer, name), { name, values, from: layer }];
    },
    dropTheme(layer, name) {
      themes = others(layer, name);
    },
  };
}

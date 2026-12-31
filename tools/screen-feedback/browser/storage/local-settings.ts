import type { SettingsPlace } from "../../core/open-settings.ts";
import { type Given, withValue } from "../../core/settings.ts";

const key = "screen-feedback";

function readPerson(): Given {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return typeof found === "object" && found !== null ? (found as Given) : {};
  } catch {
    return {};
  }
}

export const localSettings = (repository: Given): SettingsPlace => ({
  read: () => ({ given: { repository, person: readPerson() }, mistakes: [] }),
  keep(_layer, name, value) {
    localStorage.setItem(key, JSON.stringify(withValue(readPerson(), name, value)));
  },
});
export const onSettingsElsewhere = (hear: () => void): void =>
  addEventListener("storage", (event) => event.key === key && hear());

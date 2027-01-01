import type { SettingsPlace } from "../../core/open-settings.ts";
import { type Given, withValue } from "../../core/settings.ts";

const key = "screen-feedback";

function readUser(): Given {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return typeof found === "object" && found !== null ? (found as Given) : {};
  } catch {
    return {};
  }
}

export const localSettings = (repository: Given): SettingsPlace => ({
  read: () => ({ given: { repository, user: readUser() }, mistakes: [] }),
  keep(_layer, name, value) {
    localStorage.setItem(key, JSON.stringify(withValue(readUser(), name, value)));
  },
});
export const onSettingsElsewhere = (hear: () => void): void =>
  addEventListener("storage", (event) => event.key === key && hear());

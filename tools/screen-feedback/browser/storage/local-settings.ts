import type { SettingsPlace } from "../../core/open-settings.ts";
import type { Given } from "../../core/settings.ts";

const key = "screen-feedback";

function readPerson(): Given {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return typeof found === "object" && found !== null ? (found as Given) : {};
  } catch {
    // Why: a browser can refuse all storage, and without settings of the person the tool still works.
    return {};
  }
}

/** The page says what holds for everybody, and this browser keeps what the person has changed. */
export const localSettings = (repository: Given): SettingsPlace => ({
  read: () => ({ given: { repository, person: readPerson() }, mistakes: [] }),
  keep(_layer, name, value) {
    // Why: JSON leaves out what is undefined.
    localStorage.setItem(key, JSON.stringify({ ...readPerson(), [name]: value }));
  },
});
/** Calls when another window has changed them. */
export const onSettingsElsewhere = (hear: () => void): void =>
  addEventListener("storage", (event) => event.key === key && hear());

import { suite, test } from "node:test";

import {
  assertNothingOverlaps,
  inBrowserForLong,
  type Look,
  windows,
} from "./fixtures/nothing-overlaps.ts";
import { pressInSettings } from "./fixtures/stage.ts";

const looksOfPanel: readonly Look[] = [
  ["small", (person) => person.press("Collapse")],
  ["large", (person) => person.press("Expand")],
  ["settings", (person) => person.press("Settings"), (person) => person.press("Settings")],
];
const themes: Look = [
  "themes",
  (person) => pressInSettings(person, "Themes"),
  (person) => person.press("Settings"),
];

suite("nothing of the tool lies on another control", { concurrency: 2 }, () => {
  for (const [name, sizes] of Object.entries(windows)) {
    test(`no text does in ${name} windows, whatever the agent does`, inBrowserForLong, () =>
      assertNothingOverlaps(sizes, (state) =>
        state === "offline" ? [...looksOfPanel, themes] : looksOfPanel,
      ),
    );
  }
});

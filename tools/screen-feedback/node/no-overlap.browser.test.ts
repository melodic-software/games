import { suite, test } from "node:test";

import {
  assertNothingOverlaps,
  inBrowserForLong,
  type Look,
  windowSizes,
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
  (person) => person.pressByKeyboard("Settings").then(() => person.pressByKeyboard("Settings")),
];

suite("nothing of the tool lies on another control", { concurrency: 3 }, () => {
  for (const size of windowSizes) {
    const { width, height } = size;
    test(`no text does at ${width} x ${height}, whatever the agent does`, inBrowserForLong, () =>
      assertNothingOverlaps(size, (state) =>
        state === "offline" ? [...looksOfPanel, themes] : looksOfPanel,
      ),
    );
  }
});

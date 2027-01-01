import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";

import { openSettings, type SettingsPlace } from "../../core/open-settings.ts";

export type OpensPlace = (t: TestContext) => () => SettingsPlace;

const neon = { name: "Neon", values: { corners: 9, surface: "#112233" } };
const byUser = { ...neon, from: "user" };

export function settingsPlaceSuite(place: string, newPlace: OpensPlace): void {
  test(`several settings are kept ${place} at once, and undefined takes one back`, (t) => {
    const open = newPlace(t);
    open().keep("user", { textSize: 120, theme: "Light" });
    open().keep("user", { textSize: undefined, enter: "send" });
    const { given, themes, mistakes } = open().read();
    assert.deepEqual(given.user, { theme: "Light", enter: "send" });
    assert.deepEqual([themes, mistakes], [[], []]);
  });

  test(`a theme ${place} is written, written over and deleted by its name`, (t) => {
    const open = newPlace(t);
    open().keepTheme("user", neon);
    open().keepTheme("user", { name: "neon", values: {} });
    const themesNow = (): readonly unknown[] =>
      open()
        .read()
        .themes.toSorted((one, other) => (one.name < other.name ? -1 : 1));
    const small = { name: "neon", values: {}, from: "user" };
    assert.deepEqual(themesNow(), [byUser, small]);
    open().keepTheme("user", { ...neon, values: { corners: 3 } });
    assert.deepEqual(themesNow(), [{ ...byUser, values: { corners: 3 } }, small]);
    open().dropTheme("user", "Neon");
    open().dropTheme("user", "Gone");
    assert.deepEqual(themesNow(), [small]);
  });

  test(`what is done with themes ${place} is there for the next session`, (t) => {
    const open = newPlace(t);
    const first = openSettings(open());
    first.set("user", "corners", 9);
    first.set("user", "theme", "Light");
    first.renameTheme("user", "Neutral changed", "Round");
    first.set("user", "theme", "Round");
    const next = openSettings(open());
    assert.deepEqual([next.now(), next.mistakes()], [first.now(), []]);
    assert.deepEqual([next.now().now.theme, next.now().now.corners], ["Round", 9]);
    next.dropTheme("user", "Round");
    assert.deepEqual([open().read().themes, open().read().given.user], [[], {}]);
  });
}

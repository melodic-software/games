import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";

import { openSettings, type SettingsPlace } from "../../core/open-settings.ts";

export type OpensPlace = (t: TestContext) => () => SettingsPlace;

const neon = { name: "Neon", values: { corners: 9, surface: "#112233" } };
const byPerson = { ...neon, from: "person" };

export function settingsPlaceSuite(place: string, newPlace: OpensPlace): void {
  test(`several settings are kept ${place} at once, and undefined takes one back`, (t) => {
    const open = newPlace(t);
    open().keep("person", { textSize: 120, theme: "Light" });
    open().keep("person", { textSize: undefined, enter: "send" });
    const { given, themes, mistakes } = open().read();
    assert.deepEqual(given.person, { theme: "Light", enter: "send" });
    assert.deepEqual([themes, mistakes], [[], []]);
  });

  test(`a theme ${place} is written, written over and deleted by its name`, (t) => {
    const open = newPlace(t);
    open().keepTheme("person", neon);
    open().keepTheme("person", { name: "neon", values: {} });
    const themesNow = (): readonly unknown[] =>
      open()
        .read()
        .themes.toSorted((one, other) => (one.name < other.name ? -1 : 1));
    const small = { name: "neon", values: {}, from: "person" };
    assert.deepEqual(themesNow(), [byPerson, small]);
    open().keepTheme("person", { ...neon, values: { corners: 3 } });
    assert.deepEqual(themesNow(), [{ ...byPerson, values: { corners: 3 } }, small]);
    open().dropTheme("person", "Neon");
    open().dropTheme("person", "Gone");
    assert.deepEqual(themesNow(), [small]);
  });

  test(`what is done with themes ${place} is there for the next session`, (t) => {
    const open = newPlace(t);
    const first = openSettings(open());
    first.set("person", "corners", 9);
    first.set("person", "theme", "Light");
    first.renameTheme("person", "Neutral changed", "Round");
    first.set("person", "theme", "Round");
    const next = openSettings(open());
    assert.deepEqual([next.now(), next.mistakes()], [first.now(), []]);
    assert.deepEqual([next.now().now.theme, next.now().now.corners], ["Round", 9]);
    next.dropTheme("person", "Round");
    assert.deepEqual([open().read().themes, open().read().given.person], [[], {}]);
  });
}

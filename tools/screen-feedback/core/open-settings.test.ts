import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { always, anyTheme } from "./fixtures/looks.ts";
import { memorySettings } from "./fixtures/memory-settings.ts";
import { lookRules } from "./look-rules.ts";
import { NotSet, openSettings } from "./open-settings.ts";
import type { Layer, OwnTheme, Said } from "./settings.ts";
import { textOfTheme } from "./theme-file.ts";

function openWith({ given = {}, themes = [] }: Partial<Said> = {}) {
  const place = memorySettings();
  for (const layer of ["repository", "user"] as const) {
    place.keep(layer, given[layer] ?? {});
  }
  for (const { from, ...theme } of themes) {
    place.keepTheme(from, theme);
  }
  const settings = openSettings(place);
  let changes = 0;
  settings.onChange(() => {
    changes += 1;
  });
  return {
    ...settings,
    place,
    changes: () => changes,
    saidBy: (layer: Layer) => place.read().given[layer],
    own: () =>
      settings
        .now()
        .themes.filter(({ from }) => from !== "tool")
        .map(({ name, from, values }) => ({ name, from, values })),
  };
}
const valuesAtStartOfLook = Object.fromEntries(
  lookRules.map(([name, rule]) => [name, rule.default]),
);
const neon: OwnTheme = { name: "Neon", from: "user", values: { corners: 9 } };

test("another theme keeps what was changed on the one before, as one change", () => {
  const { set, own, saidBy, now, changes } = openWith({
    given: { user: { theme: "Dark green", corners: 9, enter: "send" } },
  });
  assert.equal(set("user", "theme", "Light"), "Dark green changed");
  assert.deepEqual(own(), [
    {
      name: "Dark green changed",
      from: "user",
      values: { palette: "own", colorScheme: "dark", corners: 9, border: 0, shadow: 150 },
    },
  ]);
  assert.deepEqual(saidBy("user"), { enter: "send", theme: "Light" });
  assert.deepEqual([now().now.colorScheme, now().now.corners, changes()], ["light", 5, 1]);
  set("user", "corners", 7);
  set("user", "theme", "Dark green changed");
  assert.equal(now().now.corners, 9, "it can be chosen again");
  set("user", "corners", 8);
  assert.equal(set("user", "theme", "Light"), "Dark green changed changed");
});

test("nothing is kept when nothing would be lost", () => {
  const { set, own, saidBy } = openWith({ given: { user: { corners: 9 } } });
  assert.equal(set("user", "theme", "Neutral"), undefined);
  assert.deepEqual(saidBy("user"), { corners: 9, theme: "Neutral" }, "it held already");
  set("user", "corners", 5);
  assert.equal(set("user", "theme", "Light"), undefined);
  assert.deepEqual([own(), saidBy("user")], [[], { theme: "Light" }]);
});

test("a theme that is taken back keeps what was changed too", () => {
  const { set, own, now } = openWith({
    given: { repository: { theme: "Light" }, user: { theme: "Neutral", border: 3 } },
  });
  assert.equal(set("user", "theme", undefined), "Neutral changed");
  assert.deepEqual([own().length, now().now.colorScheme, now().now.border], [1, "light", 1]);
});

test("a value or a theme that cannot be is refused, and nothing changes", () => {
  const { set, saidBy, changes } = openWith({ given: { user: { corners: 9 } }, themes: [neon] });
  assert.throws(() => set("user", "theme", "Gone"), /It can be: Neutral, .*, Neon\./);
  assert.throws(() => set("user", "corners", 99), NotSet);
  assert.throws(() => set("repository", "theme", "Neon"), NotSet, "others do not have it");
  assert.deepEqual([saidBy("user"), saidBy("repository"), changes()], [{ corners: 9 }, {}, 0]);
});

test("a saved theme is what the layer sees, is chosen, and leaves the look as it was", () => {
  const { saveTheme, own, now, saidBy, changes } = openWith({
    given: {
      repository: { theme: "Light", border: 2 },
      user: { corners: 9, textSize: 100, enter: "send" },
    },
  });
  const { now: before } = now();
  saveTheme("user", "Mine");
  assert.deepEqual(own(), [
    {
      name: "Mine",
      from: "user",
      values: { palette: "own", colorScheme: "light", corners: 9, border: 2 },
    },
  ]);
  assert.deepEqual(now().now, { ...before, theme: "Mine" });
  assert.deepEqual([saidBy("user"), changes()], [{ enter: "send", theme: "Mine" }, 1]);
  assert.throws(() => saveTheme("user", " Mine"), /"name" cannot be " Mine"/);
});

test("a theme saved under the name that holds already still shows what was seen", () => {
  const { saveTheme, now } = openWith({
    given: { repository: { theme: "Light", corners: 3 }, user: { corners: 9 } },
  });
  const { now: before } = now();
  saveTheme("user", "Light");
  assert.deepEqual(now().now, before);
});

test("the repository saves only what everybody sees there", () => {
  const { saveTheme, own, now } = openWith({
    given: { repository: { border: 2 }, user: { corners: 9 } },
  });
  saveTheme("repository", "Ours");
  assert.deepEqual(own(), [{ name: "Ours", from: "repository", values: { border: 2 } }]);
  assert.deepEqual([now().now.theme, now().now.corners], ["Ours", 9]);
});

test("a theme is written as it is, and never with a mistake", () => {
  const { keepTheme, own, changes } = openWith();
  keepTheme("user", { name: "Neon", values: { corners: 9 } });
  assert.deepEqual([own(), changes()], [[neon], 1]);
  assert.throws(
    () => keepTheme("user", { name: "Neon", values: { corners: 99 } }),
    /"corners" cannot be 99/,
  );
  assert.deepEqual(own(), [neon]);
});

test("an imported theme gets a free name, and is not chosen", () => {
  const { importTheme, own, now } = openWith({ themes: [neon] });
  assert.equal(importTheme("user", textOfTheme({ ...neon, name: "NEON" }), "a.json"), "NEON 2");
  assert.deepEqual(own(), [neon, { ...neon, name: "NEON 2" }]);
  assert.equal(now().now.theme, "Neutral");
  assert.throws(() => importTheme("user", "{", "a.json"), /^Error: a\.json: /);
});

test("a renamed theme stays chosen where its layer had chosen it", () => {
  const { renameTheme, own, now, saidBy, changes } = openWith({
    given: { user: { theme: "Neon", border: 3 } },
    themes: [neon],
  });
  assert.equal(renameTheme("user", "Neon", "light"), "light 2");
  assert.deepEqual(own(), [{ ...neon, name: "light 2" }]);
  assert.deepEqual(saidBy("user"), { theme: "light 2", border: 3 });
  assert.deepEqual([now().now.corners, now().now.border, changes()], [9, 3, 1]);
  assert.equal(renameTheme("user", "light 2", "Light 2"), "Light 2", "its own name is free");
  for (const [name, wished] of [
    ["Light", "Mine"],
    ["Light 2", " "],
  ] as const) {
    assert.throws(() => renameTheme("user", name, wished), NotSet);
  }
});

test("a chosen theme that is deleted is no longer chosen, and its changes are kept", () => {
  const { dropTheme, own, now, saidBy, changes } = openWith({
    given: { user: { theme: "Neon", border: 3 } },
    themes: [neon],
  });
  assert.equal(dropTheme("user", "Neon"), "Neon changed");
  assert.deepEqual(own(), [
    { name: "Neon changed", from: "user", values: { corners: 9, border: 3 } },
  ]);
  assert.deepEqual([saidBy("user"), now().now.theme, changes()], [{}, "Neutral", 1]);
  assert.throws(() => dropTheme("user", "Neon"), /no theme "Neon" that belongs to the user/);
});

test("a deleted theme that covered another one of its name leaves that one chosen", () => {
  const { dropTheme, now, saidBy } = openWith({
    given: { user: { theme: "Light", border: 3 } },
    themes: [{ ...neon, name: "Light" }],
  });
  assert.equal(dropTheme("user", "Light"), undefined);
  assert.deepEqual(saidBy("user"), { theme: "Light", border: 3 });
  assert.deepEqual([now().now.colorScheme, now().now.border], ["light", 3]);
});

test("a whole look is worn as one change, with as little said as it takes", () => {
  const user = { theme: "Neon", border: 3, enter: "send" };
  const { wearLook, now, saidBy, own, changes } = openWith({ given: { user }, themes: [neon] });
  const { now: before } = now();
  const light = { palette: "own", colorScheme: "light" } as const;
  wearLook("user", { name: "Light", values: { ...light, corners: 9 } });
  assert.deepEqual(saidBy("user"), { enter: "send", theme: "Light", corners: 9 });
  wearLook("user", { name: "Neutral", values: {} });
  assert.deepEqual(saidBy("user"), { enter: "send" });
  wearLook("user", { name: "Neon", values: { corners: 9, border: 3 } });
  assert.deepEqual([saidBy("user"), now().now], [user, before]);
  assert.deepEqual([own(), changes()], [[neon], 3]);
  wearLook("user", { name: "Gone", values: {} });
  assert.deepEqual(saidBy("user"), { enter: "send", theme: "Neon", corners: 5 });
});

test("whatever was set before, exactly the look that is worn is seen", async () => {
  await fc.assert(
    fc.property(anyTheme, anyTheme, anyTheme, (ofRepository, ofUser, values) => {
      const { wearLook, now } = openWith({
        given: { repository: { theme: "Light", ...ofRepository }, user: ofUser },
        themes: [neon],
      });
      for (const name of ["Neon", "Light"]) {
        wearLook("user", { name, values });
        const { theme, ...look } = now().now;
        assert.deepEqual([theme, look], [name, { ...look, ...valuesAtStartOfLook, ...values }]);
      }
    }),
    always,
  );
});

test("the repository gets the look of the person, with the file of their theme", () => {
  const user = { theme: "Neon", border: 3, enter: "send" };
  const { giveLook, own, now, saidBy, place, changes } = openWith({
    given: { repository: { theme: "Light", shadow: 0, marks: "all" }, user },
    themes: [neon],
  });
  const { now: before } = now();
  giveLook();
  assert.deepEqual(saidBy("repository"), { marks: "all", theme: "Neon", border: 3 });
  assert.deepEqual([saidBy("user"), now().now, changes()], [user, before, 1]);
  assert.deepEqual(own(), [neon]);
  place.dropTheme("user", "Neon");
  place.keep("user", { theme: undefined, border: undefined });
  const { now: ofOthers } = openSettings(place).now();
  assert.deepEqual([ofOthers.corners, ofOthers.border], [9, 3], "everybody has it now");
});

test("a ready-made theme is given by its name alone", () => {
  const { giveLook, own, saidBy } = openWith({ given: { user: { theme: "Light", border: 3 } } });
  giveLook();
  assert.deepEqual([own(), saidBy("repository")], [[], { theme: "Light", border: 3 }]);
});

test("when the choice cannot be written, no theme is left behind", () => {
  const { place } = openWith({ given: { user: { corners: 9 } }, themes: [neon] });
  const { set, saveTheme } = openSettings({
    ...place,
    keep() {
      throw new NotSet("The file is broken.");
    },
  });
  const { themes } = place.read();
  assert.throws(() => set("user", "theme", "Light"), /The file is broken/);
  assert.throws(() => saveTheme("user", "Neon"), /The file is broken/);
  assert.deepEqual(place.read().themes, themes);
});

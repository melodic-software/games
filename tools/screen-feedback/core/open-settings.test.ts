import assert from "node:assert/strict";
import test from "node:test";

import { memorySettings } from "./memory-storage.ts";
import { NotSet, openSettings } from "./open-settings.ts";
import type { Layer, OwnTheme, Said } from "./settings.ts";
import { textOfTheme } from "./theme-file.ts";

function openWith({ given = {}, themes = [] }: Partial<Said> = {}) {
  const place = memorySettings();
  for (const layer of ["repository", "person"] as const) {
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
const neon: OwnTheme = { name: "Neon", from: "person", values: { corners: 9 } };

test("another theme keeps what was changed on the one before, as one change", () => {
  const { set, own, saidBy, now, changes } = openWith({
    given: { person: { theme: "Dark green", corners: 9, enter: "send" } },
  });
  assert.equal(set("person", "theme", "Light"), "Dark green changed");
  assert.deepEqual(own(), [
    {
      name: "Dark green changed",
      from: "person",
      values: { palette: "own", colorScheme: "dark", corners: 9, border: 0, shadow: 150 },
    },
  ]);
  assert.deepEqual(saidBy("person"), { enter: "send", theme: "Light" });
  assert.deepEqual([now().now.colorScheme, now().now.corners, changes()], ["light", 5, 1]);
  set("person", "corners", 7);
  set("person", "theme", "Dark green changed");
  assert.equal(now().now.corners, 9, "it can be chosen again");
  set("person", "corners", 8);
  assert.equal(set("person", "theme", "Light"), "Dark green changed changed");
});

test("nothing is kept when nothing would be lost", () => {
  const { set, own, saidBy } = openWith({ given: { person: { corners: 9 } } });
  assert.equal(set("person", "theme", "Neutral"), undefined);
  assert.deepEqual(saidBy("person"), { corners: 9, theme: "Neutral" }, "it held already");
  set("person", "corners", 5);
  assert.equal(set("person", "theme", "Light"), undefined);
  assert.deepEqual([own(), saidBy("person")], [[], { theme: "Light" }]);
});

test("a theme that is taken back keeps what was changed too", () => {
  const { set, own, now } = openWith({
    given: { repository: { theme: "Light" }, person: { theme: "Neutral", border: 3 } },
  });
  assert.equal(set("person", "theme", undefined), "Neutral changed");
  assert.deepEqual([own().length, now().now.colorScheme, now().now.border], [1, "light", 1]);
});

test("a value or a theme that cannot be is refused, and nothing changes", () => {
  const { set, saidBy, changes } = openWith({ given: { person: { corners: 9 } }, themes: [neon] });
  assert.throws(() => set("person", "theme", "Gone"), /It can be: Neutral, .*, Neon\./);
  assert.throws(() => set("person", "corners", 99), NotSet);
  assert.throws(() => set("repository", "theme", "Neon"), NotSet, "others do not have it");
  assert.deepEqual([saidBy("person"), saidBy("repository"), changes()], [{ corners: 9 }, {}, 0]);
});

test("a saved theme is what the layer sees, is chosen, and leaves the look as it was", () => {
  const { saveTheme, own, now, saidBy, changes } = openWith({
    given: {
      repository: { theme: "Light", border: 2 },
      person: { corners: 9, textSize: 100, enter: "send" },
    },
  });
  const { now: before } = now();
  saveTheme("person", "Mine");
  assert.deepEqual(own(), [
    {
      name: "Mine",
      from: "person",
      values: { palette: "own", colorScheme: "light", corners: 9, border: 2 },
    },
  ]);
  assert.deepEqual(now().now, { ...before, theme: "Mine" });
  assert.deepEqual([saidBy("person"), changes()], [{ enter: "send", theme: "Mine" }, 1]);
  assert.throws(() => saveTheme("person", " Mine"), /"name" cannot be " Mine"/);
});

test("a theme saved under the name that holds already still shows what was seen", () => {
  const { saveTheme, now } = openWith({
    given: { repository: { theme: "Light", corners: 3 }, person: { corners: 9 } },
  });
  const { now: before } = now();
  saveTheme("person", "Light");
  assert.deepEqual(now().now, before);
});

test("the repository saves only what everybody sees there", () => {
  const { saveTheme, own, now } = openWith({
    given: { repository: { border: 2 }, person: { corners: 9 } },
  });
  saveTheme("repository", "Ours");
  assert.deepEqual(own(), [{ name: "Ours", from: "repository", values: { border: 2 } }]);
  assert.deepEqual([now().now.theme, now().now.corners], ["Ours", 9]);
});

test("a theme is written as it is, and never with a mistake", () => {
  const { keepTheme, own, changes } = openWith();
  keepTheme("person", { name: "Neon", values: { corners: 9 } });
  assert.deepEqual([own(), changes()], [[neon], 1]);
  assert.throws(
    () => keepTheme("person", { name: "Neon", values: { corners: 99 } }),
    /"corners" cannot be 99/,
  );
  assert.deepEqual(own(), [neon]);
});

test("an imported theme gets a free name, and is not chosen", () => {
  const { importTheme, own, now } = openWith({ themes: [neon] });
  assert.equal(importTheme("person", textOfTheme({ ...neon, name: "NEON" }), "a.json"), "NEON 2");
  assert.deepEqual(own(), [neon, { ...neon, name: "NEON 2" }]);
  assert.equal(now().now.theme, "Neutral");
  assert.throws(() => importTheme("person", "{", "a.json"), /^Error: a\.json: /);
});

test("a renamed theme stays chosen where its layer had chosen it", () => {
  const { renameTheme, own, now, saidBy, changes } = openWith({
    given: { person: { theme: "Neon", border: 3 } },
    themes: [neon],
  });
  assert.equal(renameTheme("person", "Neon", "light"), "light 2");
  assert.deepEqual(own(), [{ ...neon, name: "light 2" }]);
  assert.deepEqual(saidBy("person"), { theme: "light 2", border: 3 });
  assert.deepEqual([now().now.corners, now().now.border, changes()], [9, 3, 1]);
  assert.equal(renameTheme("person", "light 2", "Light 2"), "Light 2", "its own name is free");
  for (const [name, wished] of [
    ["Light", "Mine"],
    ["Light 2", " "],
  ] as const) {
    assert.throws(() => renameTheme("person", name, wished), NotSet);
  }
});

test("a chosen theme that is deleted is no longer chosen, and its changes are kept", () => {
  const { dropTheme, own, now, saidBy, changes } = openWith({
    given: { person: { theme: "Neon", border: 3 } },
    themes: [neon],
  });
  assert.equal(dropTheme("person", "Neon"), "Neon changed");
  assert.deepEqual(own(), [
    { name: "Neon changed", from: "person", values: { corners: 9, border: 3 } },
  ]);
  assert.deepEqual([saidBy("person"), now().now.theme, changes()], [{}, "Neutral", 1]);
  assert.throws(() => dropTheme("person", "Neon"), /no theme "Neon" that belongs to the person/);
});

test("a deleted theme that covered another one of its name leaves that one chosen", () => {
  const { dropTheme, now, saidBy } = openWith({
    given: { person: { theme: "Light", border: 3 } },
    themes: [{ ...neon, name: "Light" }],
  });
  assert.equal(dropTheme("person", "Light"), undefined);
  assert.deepEqual(saidBy("person"), { theme: "Light", border: 3 });
  assert.deepEqual([now().now.colorScheme, now().now.border], ["light", 3]);
});

test("the repository gets the look of the person, with the file of their theme", () => {
  const person = { theme: "Neon", border: 3, enter: "send" };
  const { giveLook, own, now, saidBy, place, changes } = openWith({
    given: { repository: { theme: "Light", shadow: 0, marks: "all" }, person },
    themes: [neon],
  });
  const { now: before } = now();
  giveLook();
  assert.deepEqual(saidBy("repository"), { marks: "all", theme: "Neon", border: 3 });
  assert.deepEqual([saidBy("person"), now().now, changes()], [person, before, 1]);
  assert.deepEqual(own(), [neon]);
  place.dropTheme("person", "Neon");
  place.keep("person", { theme: undefined, border: undefined });
  const { now: ofOthers } = openSettings(place).now();
  assert.deepEqual([ofOthers.corners, ofOthers.border], [9, 3], "everybody has it now");
});

test("a ready-made theme is given by its name alone", () => {
  const { giveLook, own, saidBy } = openWith({ given: { person: { theme: "Light", border: 3 } } });
  giveLook();
  assert.deepEqual([own(), saidBy("repository")], [[], { theme: "Light", border: 3 }]);
});

test("when the choice cannot be written, no theme is left behind", () => {
  const { place } = openWith({ given: { person: { corners: 9 } }, themes: [neon] });
  const { set, saveTheme } = openSettings({
    ...place,
    keep() {
      throw new NotSet("The file is broken.");
    },
  });
  const { themes } = place.read();
  assert.throws(() => set("person", "theme", "Light"), /The file is broken/);
  assert.throws(() => saveTheme("person", "Neon"), /The file is broken/);
  assert.deepEqual(place.read().themes, themes);
});

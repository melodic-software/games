import assert from "node:assert/strict";
import test from "node:test";

import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import { memoryStorage } from "./memory-storage.ts";
import { NotSet } from "./open-settings.ts";
import {
  type GivenBy,
  type Layer,
  mistakeIn,
  mistakesIn,
  type OwnTheme,
  resolve,
  type Said,
} from "./settings.ts";

const said = (given: GivenBy, themes: readonly OwnTheme[] = []): Said => ({ given, themes });
const own = (from: Layer, name: string, values: OwnTheme["values"]): OwnTheme => ({
  name,
  values,
  from,
});

test("a value that cannot be is passed over and named, and what lies below it holds", () => {
  const given = {
    repository: { textSize: 120 },
    person: { textSize: 122, theme: "blue", color: "red" },
  };
  const { now, from } = resolve(said(given));
  assert.deepEqual([now.textSize, from.textSize, from.theme], [120, "repository", "default"]);
  const mistakes = mistakesIn(said(given, [own("person", "Neon", {})]));
  assert.equal(mistakes.length, 3);
  assert.match(mistakes[0] ?? "", /person: "textSize" cannot be 122.*80 to 160 in steps of 5/);
  assert.match(mistakes[1] ?? "", /"theme" cannot be "blue".*Neutral, Dark green, .*, Neon\.$/);
});

test("a number can be its smallest and its largest value, and none beyond them", () => {
  const isAllowed = (value: number): boolean => mistakeIn("textSize", value) === undefined;
  assert.deepEqual([75, 80, 160, 165].map(isAllowed), [false, true, true, false]);
});

test("what is set lies on the theme, and the theme on the defaults", () => {
  const { now, from } = resolve(
    said({ repository: { theme: "Dark green", shadow: 200 }, person: { textSize: 120 } }),
  );
  assert.deepEqual(
    [now.palette, now.border, now.shadow, now.textSize, now.corners],
    ["dark-green", 0, 200, 120, 5],
  );
  assert.deepEqual(
    [from.theme, from.palette, from.shadow, from.textSize, from.corners],
    ["repository", "theme", "repository", "person", "default"],
  );
});

test("another theme of the person begins anew, and leaves what is no look alone", () => {
  const repository = { theme: "Light", corners: 12, enter: "send" };
  const other = resolve(said({ repository, person: { theme: "Dark green" } }));
  assert.deepEqual(
    [other.now.corners, other.from.corners, other.now.shadow, other.now.enter],
    [5, "default", 150, "send"],
  );
  const same = resolve(said({ repository, person: { theme: "Light" } }));
  assert.deepEqual([same.now.corners, same.from.theme], [12, "person"]);
  const unknown = resolve(said({ repository, person: { theme: "Gone", border: 3 } }));
  assert.deepEqual([unknown.now.theme, unknown.now.corners, unknown.now.border], ["Light", 12, 3]);
});

test("without one setting of the person, all others still count", () => {
  const { without } = resolve(
    said({
      repository: { textSize: 120, theme: "Light", corners: 12 },
      person: { textSize: 80, theme: "Dark green", border: 3 },
    }),
  );
  assert.deepEqual(
    [without.textSize, without.theme, without.border, without.corners, without.palette],
    [100, "Light", 0, 5, "dark-green"],
  );
});

test("a later theme covers an earlier one with the same name, also the default one", () => {
  const themes = [
    own("person", "Light", { corners: 3 }),
    own("person", "Neutral", { border: 4 }),
    own("repository", "Light", { corners: 9 }),
    own("repository", "Ours", {}),
  ];
  const { now, themes: shelf } = resolve(said({}, themes));
  assert.equal(now.border, 4);
  assert.deepEqual(
    shelf.filter(({ from }) => from !== "tool").map(({ name, from }) => `${name} of ${from}`),
    ["Neutral of person", "Light of person", "Ours of repository"],
  );
  assert.equal(resolve(said({ person: { theme: "Light" } }, themes)).now.corners, 3);
});

test("every window shows what the person sets, and after putting back what the repository says", async () => {
  const { openTab, person, settings } = await openWithOneTab(memoryStorage());
  const windows = [windowIn(person), windowIn(openTab())];
  const sizes = (): number[] => windows.map((shown) => shown().settings.now.textSize);
  settings.set("repository", "textSize", 120);
  await person.set("textSize", 80);
  assert.deepEqual(sizes(), [80, 80]);
  await assert.rejects(person.set("textSize", 81), NotSet);
  assert.deepEqual(sizes(), [80, 80]);
  await person.set("textSize", undefined);
  assert.deepEqual(sizes(), [120, 120]);
});

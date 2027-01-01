import assert from "node:assert/strict";
import test from "node:test";

import { stateOfControl } from "./controls.ts";
import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import { memoryStorage } from "./memory-storage.ts";
import { NotSet } from "./open-settings.ts";
import {
  type GivenBy,
  type Layer,
  mistakeIn,
  mistakesIn,
  type OwnTheme,
  readWritten,
  resolve,
  type Said,
  withChanges,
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
    user: { textSize: 122, theme: "blue", color: "red" },
  };
  const { now, from } = resolve(said(given));
  assert.deepEqual([now.textSize, from.textSize, from.theme], [120, "repository", "default"]);
  const mistakes = mistakesIn(said(given, [own("user", "Neon", {})]));
  assert.equal(mistakes.length, 3);
  assert.match(mistakes[0] ?? "", /user: "textSize" cannot be 122.*80 to 160 in steps of 5/);
  assert.match(mistakes[1] ?? "", /"theme" cannot be "blue".*Neutral, Dark green, .*, Neon\.$/);
});

test("the kinds of comments of the person win over those of the repository, as a whole", () => {
  const repository = { commentKinds: { fix: "Fix", idea: "Idea" } };
  const user = { commentKinds: { good: "Good", bad: "Bad" } };
  assert.deepEqual(resolve(said({ repository, user })).commentKinds, user.commentKinds);
  const faulty = { commentKinds: { Fix: "Fix", idea: "" } };
  assert.deepEqual(
    resolve(said({ repository, user: faulty })).commentKinds,
    repository.commentKinds,
  );
  assert.equal(mistakesIn(said({ user: faulty })).length, 1);
  assert.equal("commentKinds" in resolve(said({})), false);
});

test("a number can be its smallest and its largest value, and none beyond them", () => {
  const isAllowed = (value: number): boolean => mistakeIn("textSize", value) === undefined;
  assert.deepEqual([75, 80, 160, 165].map(isAllowed), [false, true, true, false]);
});

test("what is set lies on the theme, and the theme on the defaults", () => {
  const { now, from } = resolve(
    said({ repository: { theme: "Dark green", shadow: 200 }, user: { textSize: 120 } }),
  );
  assert.deepEqual(
    [now.colorScheme, now.border, now.shadow, now.textSize, now.radius],
    ["dark", 0, 200, 120, 5],
  );
  assert.deepEqual(
    [from.theme, from.colorScheme, from.shadow, from.textSize, from.radius],
    ["repository", "theme", "repository", "user", "default"],
  );
});

test("another theme of the person begins anew, and leaves what is no look alone", () => {
  const repository = { theme: "Light", radius: 12, enter: "send" };
  const other = resolve(said({ repository, user: { theme: "Dark green" } }));
  assert.deepEqual(
    [other.now.radius, other.from.radius, other.now.shadow, other.now.enter],
    [5, "default", 150, "send"],
  );
  const same = resolve(said({ repository, user: { theme: "Light" } }));
  assert.deepEqual([same.now.radius, same.from.theme], [12, "user"]);
  const unknown = resolve(said({ repository, user: { theme: "Gone", border: 3 } }));
  assert.deepEqual([unknown.now.theme, unknown.now.radius, unknown.now.border], ["Light", 12, 3]);
});

test("without one setting of the person, all others still count", () => {
  const { without } = resolve(
    said({
      repository: { textSize: 120, theme: "Light", radius: 12 },
      user: { textSize: 80, theme: "Dark green", border: 3 },
    }),
  );
  assert.deepEqual(
    [without.textSize, without.theme, without.border, without.radius, without.colorScheme],
    [100, "Light", 0, 5, "dark"],
  );
});

test("a later theme covers an earlier one with the same name, also the default one", () => {
  const themes = [
    own("user", "Light", { radius: 3 }),
    own("user", "Neutral", { border: 4 }),
    own("repository", "Light", { radius: 9 }),
    own("repository", "Ours", {}),
  ];
  const { now, themes: shelf } = resolve(said({}, themes));
  assert.equal(now.border, 4);
  assert.deepEqual(
    shelf.filter(({ from }) => from !== "tool").map(({ name, from }) => `${name} of ${from}`),
    ["Neutral of user", "Light of user", "Ours of repository"],
  );
  assert.equal(resolve(said({ user: { theme: "Light" } }, themes)).now.radius, 3);
});

test("where a window stands is merged field by field, and a field that cannot be is passed over", () => {
  const given = said({
    repository: {
      windows: { panel: { position: "left", sideWidth: 30 }, files: { position: "top-left" } },
    },
    user: { windows: { panel: { position: "floating", x: 20.5, y: -1 }, comments: "left" } },
  });
  assert.deepEqual(resolve(given).windows, {
    panel: { position: "floating", x: 20.5, sideWidth: 30 },
    files: { position: "top-left" },
    comments: {},
  });
  assert.deepEqual(resolve(given).windowsOfUser, ["panel", "comments"]);
  const [ofPanel = "", ofComments = "", ...others] = mistakesIn(given);
  assert.match(ofPanel, /user: "windows\.panel\.y" cannot be -1.*0 to 100000/);
  assert.match(ofComments, /"windows\.comments" is an object with any of: position, /);
  assert.deepEqual(others, []);
  assert.match(mistakeIn("windows.panel", { color: "red" }) ?? "", /has no "color"/);
});

test("setting a part of a window keeps the rest of it, and all other windows", () => {
  const both = withChanges(
    { font: "page" },
    {
      "windows.panel": { position: "left", isCollapsed: true },
      "windows.files": { position: "top-left" },
    },
  );
  const next = withChanges(both, { "windows.panel": { position: "right" } });
  assert.deepEqual(next, {
    font: "page",
    windows: { panel: { position: "right", isCollapsed: true }, files: { position: "top-left" } },
  });
  assert.deepEqual(withChanges(next, { "windows.panel": undefined }), {
    font: "page",
    windows: { files: { position: "top-left" } },
  });
});

test("a control is shown until the repository or the person says otherwise, and the person wins", () => {
  const repository = { controls: { point: "hidden", pen: "off", search: "off", ruler: "off" } };
  const user = withChanges({ font: "page" }, { "controls.point": "shown" });
  assert.deepEqual(user, { font: "page", controls: { point: "shown" } });
  const { now, from, without } = resolve(said({ repository, user }));
  const names = ["point", "pen", "arrow"] as const;
  assert.deepEqual(
    names.map((name) => stateOfControl(now, name)),
    ["shown", "off", "shown"],
  );
  assert.deepEqual(
    names.map((name) => from[`controls.${name}`]),
    ["user", "repository", "default"],
  );
  assert.equal(stateOfControl(without, "point"), "hidden");
  const [ofPart = "", ofUnknown = "", ...others] = mistakesIn(said({ repository, user }));
  assert.match(ofPart, /"controls\.search" cannot be "off"\. It can be: shown, hidden/);
  assert.match(ofUnknown, /no setting "controls\.ruler"/);
  assert.deepEqual(others, []);
  assert.match(mistakesIn(said({ user: { controls: "off" } }))[0] ?? "", /no setting "controls"/);
  assert.deepEqual(withChanges(user, { "controls.point": undefined }), {
    font: "page",
    controls: {},
  });
});

test("what is written in a command is read as the value that the rule wants", () => {
  assert.deepEqual(readWritten("windows.panel.isCollapsed", "true").value, { isCollapsed: true });
  assert.deepEqual(readWritten("windows.panel.x", "20.5").value, { x: 20.5 });
  const { name, value } = readWritten("windows.panel.panes", "files, comments");
  assert.deepEqual([value, mistakeIn(name, value)], [{ panes: ["files", "comments"] }, undefined]);
  for (const wrong of ["files,files", "", "files,1"]) {
    const written = readWritten("windows.panel.panes", wrong);
    assert.match(mistakeIn(name, written.value) ?? "", /different names, with commas/);
  }
  assert.deepEqual(readWritten("windows.panel.position", "7"), {
    name: "windows.panel",
    value: { position: "7" },
  });
  assert.deepEqual(readWritten("textSize", "120"), { name: "textSize", value: 120 });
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

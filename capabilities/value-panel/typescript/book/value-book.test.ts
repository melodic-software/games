import assert from "node:assert/strict";
import test from "node:test";

import { kites, paint } from "../example/lists.ts";
import { digits, helpOf, shortUnit, type Values } from "./value.ts";
import { ValueBook } from "./value-book.ts";

const wind = { subject: "kites", id: "windSpeed" };

test("A slow drag filled the history with a hundred steps.", () => {
  const book = new ValueBook([kites]);
  for (let step = 1; step <= 100; step += 1) {
    book.set(wind, 9 + step / 100);
  }
  book.settle();
  assert.deepEqual(book.history, { place: 1, count: 1, last: "Wind speed", next: "" });
  book.goTo(0);
  assert.equal(book.now(wind), 9);
  assert.equal(book.history.next, "Wind speed");
  book.goTo(1);
  assert.equal(book.now(wind), 10);
});

test("a drag that comes back to where it began is no change", () => {
  const book = new ValueBook([kites]);
  book.set(wind, 12);
  book.set(wind, 9);
  book.settle();
  assert.equal(book.history.count, 0);
});

test("a user of the panel hears a whole values file, for every kind of value", () => {
  const book = new ValueBook([kites, paint]);
  const heard: Values[] = [];
  book.onChange((subject) => heard.push(book.valuesOf(subject)));
  book.set(wind, 12);
  book.set({ subject: "kites", id: "gusts" }, false);
  book.set({ subject: "kites", id: "tails" }, "rope");
  book.set({ subject: "paint", id: "sail" }, "#123456");
  const [, , last, color] = heard;
  assert.deepEqual(
    Object.values(last?.values ?? {}).map(({ now }) => now),
    [12, 45, "rope", "nylon", false],
  );
  assert.equal(last?.format, "values");
  assert.equal(color?.values["sail"]?.now, "#123456");
  assert.equal(kites.values.windSpeed.now, 9, "the file that was given stays as it was");
});

test("two sets stand beside each other, and one never changes the other", () => {
  const book = new ValueBook([kites]);
  book.set(wind, 15);
  book.settle();
  assert.ok(book.isDifferent(wind));
  assert.equal(book.valuesOf("kites", "B").values["windSpeed"]?.now, 9);
  book.copyToOther("kites");
  assert.equal(book.valuesOf("kites", "B").values["windSpeed"]?.now, 15);
  book.keepAs("kites", "Gale");
  assert.equal(book.isUnsaved("kites"), false);
  book.set(wind, 3);
  assert.ok(book.isUnsaved("kites"));
  assert.equal(book.nameOf("kites", "A"), "Gale");
});

test("numbers and units are written as a person reads them", () => {
  assert.equal(digits(1, 26), "26");
  assert.equal(digits(1, 26.25), "26.25", "a finer setting from a file is shown, not rounded");
  assert.equal(digits(0.1, 9), "9.0");
  assert.deepEqual(["% of height", "degrees", "per minute", "cm", "of distance"].map(shortUnit), [
    "%",
    "°",
    "/min",
    "cm",
    "",
  ]);
  const { billow, tails } = kites.values;
  assert.equal(helpOf(billow), "How far the cloth fills and ripples. From 0 to 100 %.");
  assert.equal(helpOf(tails), "It takes effect the next time this starts.");
});

const at = (id: string) => ({ subject: "kites", id });

test("taking one change back leaves the others, and all back is exactly the start", () => {
  const book = new ValueBook([kites]);
  const start = book.settingsOf("kites");
  const before = Date.now();
  book.set(at("windSpeed"), 12);
  book.settle();
  book.by = "player";
  book.set(at("billow"), 80);
  book.set(at("billow"), 85);
  book.settle();
  book.set(at("gusts"), false);
  const changes = book.changed("kites");
  assert.deepEqual(
    changes.map(({ id, from, to, by }) => [id, from, to, by]),
    [
      ["windSpeed", 9, 12, ""],
      ["billow", 45, 85, "player"],
      ["gusts", true, false, "player"],
    ],
  );
  assert.ok(changes.every((change) => change.at >= before && change.at <= Date.now()));
  book.reset(at("windSpeed"));
  assert.deepEqual(
    book.changed("kites").map(({ id }) => id),
    ["billow", "gusts"],
  );
  assert.equal(book.history.last, "Wind speed", "taking back is a change that can be undone");
  book.goTo(book.history.place - 1);
  assert.equal(book.now(at("windSpeed")), 12);
  book.resetMany("kites", ["windSpeed", "billow", "gusts"]);
  assert.deepEqual(book.settingsOf("kites"), start);
  assert.equal(book.history.last, "3 put back");
  book.goTo(book.history.place - 1);
  assert.equal(book.changed("kites").length, 3, "one step brings all three again");
});

test("after values are kept, back means back to them", () => {
  const book = new ValueBook([kites]);
  book.set(at("windSpeed"), 12);
  book.startHere("kites");
  assert.deepEqual(book.changed("kites"), []);
  book.set(at("windSpeed"), 15);
  assert.equal(book.changed("kites")[0]?.from, 12);
  book.reset(at("windSpeed"));
  assert.equal(book.now(at("windSpeed")), 12);
  assert.equal(kites.values.windSpeed.start, 9, "the file that was given stays as it was");
});

test("A saved set gave the game a number past the end of its range.", () => {
  const book = new ValueBook([kites, paint]);
  const old = JSON.parse(`{
    "windSpeed": 99, "billow": "soft", "tails": "chain", "cloth": "silk", "gusts": 1,
    "constructor": 5, "gone": 7
  }`);
  book.load("kites", { name: "Gale", settings: old });
  const { windSpeed, billow, tails, cloth, gusts } = book.settingsOf("kites");
  assert.deepEqual([windSpeed, billow, tails, cloth, gusts], [20, 45, "ribbon", "silk", true]);
  assert.equal(Object.keys(book.settingsOf("kites")).length, 5);
  assert.equal(book.isUnsaved("kites"), false);
  book.load("paint", { name: "Old", settings: { sail: "#0AF", trim: "sky" } });
  assert.deepEqual(book.settingsOf("paint"), { sail: "#00aaff", trim: "#f5bf45" });
});

test("Undo and redo took the name from a set that was saved.", () => {
  const book = new ValueBook([kites]);
  const seen = (): unknown[] => [book.nameOf("kites", "A"), book.isUnsaved("kites")];
  const goBy = (steps: number): unknown[] => {
    book.goTo(book.history.place + steps);
    return seen();
  };
  book.set(wind, 12);
  book.keepAs("kites", "Gale");
  assert.deepEqual(goBy(-1), ["", false]);
  assert.deepEqual(goBy(1), ["Gale", false]);
  book.set(wind, 15);
  book.settle();
  assert.deepEqual(goBy(-1), ["Gale", false]);
  book.keepAs("kites", "Storm");
  assert.deepEqual(goBy(1), ["Gale", true], "the later change was made to Gale");
  assert.deepEqual(goBy(-1), ["Storm", false], "both sides know the new name");
  book.load("kites", { name: "Same", settings: { windSpeed: 12 } });
  assert.deepEqual(goBy(-1), ["", false]);
  assert.deepEqual(goBy(1), ["Same", false], "also when a set was loaded that changes nothing");
});

test("A slow save called values saved that were changed after it was sent.", () => {
  const book = new ValueBook([kites]);
  const seen = (): unknown[] => [book.nameOf("kites", "A"), book.isUnsaved("kites", "A")];
  book.set(wind, 12);
  const gale = book.sending("kites");
  book.set(wind, 15);
  book.keepAs("kites", "Gale", gale);
  assert.deepEqual(seen(), ["Gale", true]);
  book.goTo(1);
  assert.deepEqual(seen(), ["Gale", false], "what was sent is saved");
  book.goTo(2);
  assert.deepEqual(seen(), ["Gale", true]);

  const storm = book.sending("kites");
  book.goTo(0);
  book.keepAs("kites", "Storm", storm);
  assert.deepEqual(seen(), ["", false], "undone before the answer came");
  book.goTo(2);
  assert.deepEqual(seen(), ["Storm", false]);

  const breeze = book.sending("kites");
  book.load("kites", { name: "Calm", settings: { windSpeed: 2 } });
  book.activate("kites", "B");
  book.keepAs("kites", "Breeze", breeze);
  assert.deepEqual(seen(), ["Calm", false], "another set was put there meanwhile");
  assert.equal(book.nameOf("kites", "B"), "", "the set in use now was not the one sent");
  book.goTo(2);
  assert.deepEqual(seen(), ["Breeze", false]);
});

import assert from "node:assert/strict";
import test from "node:test";

import { kites, paint } from "./fixtures/fixture-values.ts";
import {
  colorOf,
  digits,
  fitting,
  helpOf,
  readSetting,
  shortUnit,
  type Value,
  type Values,
} from "./value.ts";
import { ValueBook } from "./value-store.ts";

const at = (id: string) => ({ subject: "kites", id });
const wind = at("windSpeed");
const slotA = (book: ValueBook): unknown[] => [
  book.nameOf("kites", "A"),
  book.isUnsaved("kites", "A"),
];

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
  book.set(at("gusts"), false);
  book.set(at("tails"), "rope");
  book.set({ subject: "paint", id: "sail" }, "#123456");
  const [, , last, color] = heard;
  assert.deepEqual(
    Object.values(last?.values ?? {}).map(({ now }) => now),
    [12, 45, "rope", "nylon", false],
  );
  assert.equal(last?.format, "values");
  assert.equal(color?.values.sail?.now, "#123456");
  assert.equal(kites.values.windSpeed.now, 9, "the file that was given stays as it was");
});

test("two slots stand beside each other, and one never changes the other", () => {
  const book = new ValueBook([kites]);
  book.set(wind, 15);
  book.settle();
  assert.ok(book.isDifferent(wind));
  assert.equal(book.valuesOf("kites", "B").values.windSpeed?.now, 9);
  book.copyToOther("kites");
  assert.equal(book.valuesOf("kites", "B").values.windSpeed?.now, 15);
  book.keepAs("kites", "Gale");
  assert.equal(book.isUnsaved("kites"), false);
  book.set(wind, 3);
  assert.ok(book.isUnsaved("kites"));
  assert.equal(book.nameOf("kites", "A"), "Gale");
});

const windier: Values = {
  ...kites,
  values: { ...kites.values, windSpeed: { ...kites.values.windSpeed, start: 12, now: 12 } },
};
const windIn = (book: ValueBook) => [
  book.valuesOf("kites", "A").values.windSpeed?.now,
  book.valuesOf("kites", "B").values.windSpeed?.now,
];
function peekingAtB(): ValueBook {
  const book = new ValueBook([kites]);
  book.set(wind, 15);
  book.settle();
  book.peek("kites");
  assert.deepEqual([book.now(wind), book.other(wind)], [9, 15], "B is seen");
  return book;
}

test("Whatever changed during a peek went into the slot that was only looked at.", () => {
  for (const [act, [a, b]] of [
    [(book) => book.follow(windier), [12, 9]],
    [(book) => book.set(wind, 3), [3, 9]],
    [(book) => book.reset(wind), [9, 9]],
    [(book) => book.resetMany("kites", ["windSpeed"]), [9, 9]],
    [(book) => book.load("kites", { name: "Gale", settings: { windSpeed: 20 } }), [20, 9]],
    [(book) => book.copyToOther("kites"), [15, 15]],
  ] as const satisfies readonly (readonly [
    (book: ValueBook) => void,
    readonly [number, number],
  ])[]) {
    const book = peekingAtB();
    act(book);
    assert.deepEqual(windIn(book), [a, b], String(act));
    book.peek(undefined);
    assert.deepEqual([book.activeOf("kites"), book.now(wind)], ["A", a], String(act));
  }
});

test("a peek ends when another slot comes into use, by choice or by going back", () => {
  const chosen = peekingAtB();
  chosen.activate("kites", "B");
  assert.deepEqual([chosen.shownOf("kites"), chosen.peekedSubject], ["B", undefined]);
  const gone = peekingAtB();
  gone.goTo(0);
  assert.deepEqual([gone.shownOf("kites"), gone.now(wind)], ["A", 9]);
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

test("taking one change back leaves the others, and all back is exactly the start", () => {
  const book = new ValueBook([kites]);
  const start = book.settingsOf("kites");
  const before = Date.now();
  book.set(wind, 12);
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
  book.reset(wind);
  assert.deepEqual(
    book.changed("kites").map(({ id }) => id),
    ["billow", "gusts"],
  );
  assert.equal(book.history.last, "Wind speed", "taking back is a change that can be undone");
  book.goTo(book.history.place - 1);
  assert.equal(book.now(wind), 12);
  book.resetMany("kites", ["windSpeed", "billow", "gusts"]);
  assert.deepEqual(book.settingsOf("kites"), start);
  assert.equal(book.history.last, "3 reset");
  book.goTo(book.history.place - 1);
  assert.equal(book.changed("kites").length, 3, "one step brings all three again");
});

test("values that changed elsewhere bring their starts, and nothing leads back over them", () => {
  const book = new ValueBook([kites, paint]);
  const sail = { subject: "paint", id: "sail" };
  let heard = 0;
  book.set(sail, "#123456");
  book.set(wind, 12);
  book.onChange(() => {
    heard += 1;
  });
  const { windSpeed } = kites.values;
  const values = { ...kites.values, windSpeed: { ...windSpeed, start: 14, now: 15 } };
  book.follow({ ...kites, values });
  assert.deepEqual([book.now(wind), heard, book.history.count], [15, 1, 1]);
  book.reset(wind);
  assert.equal(book.now(wind), 14);
  book.goTo(0);
  assert.notEqual(book.now(sail), "#123456", "the other subject keeps its history");
  assert.equal(book.now(wind), 15, "back to what came from elsewhere, not before it");
});

test("what came from elsewhere brings the name of its preset, and the other slot keeps its own", () => {
  const book = new ValueBook([kites]);
  book.follow(kites, "Breeze");
  book.copyToOther("kites");
  const { windSpeed } = kites.values;
  const values = { ...kites.values, windSpeed: { ...windSpeed, now: 15 } };
  book.follow({ ...kites, values }, "Gale");
  assert.deepEqual([book.nameOf("kites", "A"), book.nameOf("kites", "B")], ["Gale", "Breeze"]);
  assert.deepEqual([book.isUnsaved("kites", "A"), book.isUnsaved("kites", "B")], [true, false]);
});

test("a color that is automatic shows the one it follows, and stays automatic", () => {
  const { sail } = paint.values;
  const value: Value = { ...sail, start: "auto", now: "auto", auto: "#0aa0aa" };
  assert.deepEqual(
    ["auto", "#123456"].map((setting) => colorOf(value, setting)),
    ["#0aa0aa", "#123456"],
  );
  assert.deepEqual([fitting(value, "auto"), fitting(sail, "auto")], ["auto", undefined]);
  assert.equal(readSetting(value, "auto"), "#0aa0aa");
  const notAColor: Value = { ...value, auto: "url(https://elsewhere.example)" };
  assert.deepEqual([colorOf(notAColor, "auto"), fitting(notAColor, "auto")], ["auto", undefined]);
});

test("after values are kept, back means back to them", () => {
  const book = new ValueBook([kites]);
  book.set(wind, 12);
  book.startHere("kites");
  assert.deepEqual(book.changed("kites"), []);
  book.set(wind, 15);
  assert.equal(book.changed("kites")[0]?.from, 12);
  book.reset(wind);
  assert.equal(book.now(wind), 12);
  assert.equal(kites.values.windSpeed.start, 9, "the file that was given stays as it was");
});

test("A preset gave the game a number past the end of its range.", () => {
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

test("Undo and redo took the name from a preset that was saved.", () => {
  const book = new ValueBook([kites]);
  const goBy = (steps: number): unknown[] => {
    book.goTo(book.history.place + steps);
    return slotA(book);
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
  assert.deepEqual(goBy(1), ["Same", false], "also when a preset was loaded that changes nothing");
});

test("A slow save called values saved that were changed after it was sent.", () => {
  const book = new ValueBook([kites]);
  book.set(wind, 12);
  const gale = book.sending("kites");
  book.set(wind, 15);
  book.keepAs("kites", "Gale", gale);
  assert.deepEqual(slotA(book), ["Gale", true]);
  book.goTo(1);
  assert.deepEqual(slotA(book), ["Gale", false], "what was sent is saved");
  book.goTo(2);
  assert.deepEqual(slotA(book), ["Gale", true]);

  const storm = book.sending("kites");
  book.goTo(0);
  book.keepAs("kites", "Storm", storm);
  assert.deepEqual(slotA(book), ["", false], "undone before the answer came");
  book.goTo(2);
  assert.deepEqual(slotA(book), ["Storm", false]);

  const breeze = book.sending("kites");
  book.load("kites", { name: "Calm", settings: { windSpeed: 2 } });
  book.activate("kites", "B");
  book.keepAs("kites", "Breeze", breeze);
  assert.deepEqual(slotA(book), ["Calm", false], "another preset was put there meanwhile");
  assert.equal(book.nameOf("kites", "B"), "", "the slot in use now was not the one sent");
  book.goTo(2);
  assert.deepEqual(slotA(book), ["Breeze", false]);
});

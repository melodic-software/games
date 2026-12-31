import assert from "node:assert/strict";
import { test } from "node:test";

import { comment, inBrowser, stageWith } from "./fixtures/marks.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

test("a mark is sure only while all that was stored of its thing fits", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const long = "These words fill the row. ".repeat(12);
  const key = '<button aria-label="Delete" style="width: 30px; height: 30px"></button>';
  const rows = (words: readonly string[]): string =>
    `<ul>${words.map((one) => `<li>${one} ${key}</li>`).join("")}</ul>`;
  const byPlace = (names: readonly string[], more = ""): string =>
    names
      .map((name, place) => `<div><button id="del-${place}">Delete ${name}</button>${more}</div>`)
      .join("");
  const score = (points: number, lives: number): string =>
    `<p><b id="points">${points}</b></p><p><b id="lives">${lives}</b></p>`;
  const bar = (words: string): string =>
    `<div><button id="keep">Keep</button> ${words}</div><div>Below</div>`;
  const cases: readonly {
    readonly what: string;
    readonly selector: string;
    readonly body: string;
    readonly next: string;
    readonly found: "sure" | "not sure" | "gone";
    readonly at?: string;
  }[] = [
    {
      what: "of two rows that say the same, the one that was marked is gone",
      selector: "button >> nth=0",
      body: rows(["Invoice", "Invoice"]),
      next: rows(["Invoice"]),
      found: "not sure",
    },
    {
      what: "of two rows that say the same, only the first one is left",
      selector: "button >> nth=1",
      body: rows(["Invoice", "Invoice"]),
      next: rows(["Invoice"]),
      found: "not sure",
    },
    {
      what: "a long row is gone, and the next one has the same key",
      selector: "button >> nth=0",
      body: rows([`Alpha ${long}`, `Beta ${long}`]),
      next: rows([`Beta ${long}`]),
      found: "gone",
    },
    {
      what: "long rows have another order",
      selector: "button >> nth=0",
      body: rows([`Alpha ${long}`, `Beta ${long}`]),
      next: rows([`Beta ${long}`, `Alpha ${long}`]),
      found: "sure",
      at: "button >> nth=1",
    },
    {
      what: "an id belongs to the place, and other words have it now",
      selector: "#del-0",
      body: byPlace(["Alpha", "Bravo"]),
      next: byPlace(["Bravo", "Alpha"]),
      found: "not sure",
    },
    {
      what: "an id belongs to the place, and the keys have only pictures",
      selector: "button >> nth=0",
      body: byPlace(["", ""], long).replaceAll(">Delete ", ' aria-label="Delete">'),
      next: byPlace(["", ""], `Other ${long}`).replaceAll(">Delete ", ' aria-label="Delete">'),
      found: "not sure",
    },
    {
      what: "a number is what another thing said before",
      selector: "#lives",
      body: score(2, 3),
      next: score(3, 4),
      found: "not sure",
    },
    {
      what: "only the words around a thing with an id and words of its own are new",
      selector: "#keep",
      body: bar("10:00"),
      next: bar("10:01"),
      found: "sure",
      at: "#keep",
    },
  ];
  for (const isLoadedAnew of [true, false]) {
    const { page, person, ask } = await stageWith(cleanUp, "");
    const show = (html: string): Promise<void> =>
      page.evaluate((next) => {
        document.body.innerHTML = next;
      }, html);
    const lastNow = async (): Promise<{
      readonly number: string;
      readonly place: string;
    }> => {
      const { comments } = await ask({ word: "comments" });
      const { number, place = "" } = comments.at(-1);
      const [said = "sure"] = /not sure|gone/.exec(place) ?? [];
      return { number: String(number), place: said };
    };
    for (const { what, selector, body, next, found, at } of cases) {
      await show(body);
      await comment(page, person, selector);
      await person.press("Send all");
      await person.sees("Sent");
      assert.equal((await lastNow()).place, "sure", what);
      if (isLoadedAnew) {
        await page.reload();
      }
      await show(next);
      const placeNow = async (): Promise<string> => (await lastNow()).place;
      assert.equal(await valueAtLast(placeNow, found), found, `${what}, ${isLoadedAnew}`);
      if (at) {
        const { x, y } = (await page.locator(at).boundingBox()) ?? assert.fail();
        const pin = await person.pinAt((await lastNow()).number);
        assert.ok(Math.hypot(pin.x - x, pin.y - y) < 2, what);
      }
    }
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { comment, inBrowser, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const outside = 4;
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
const sign = '<svg width="20" height="20"></svg>';
const players = (...all: readonly (readonly [string, number])[]): string =>
  `<table>${all.map(([name, points]) => `<tr><td>${name}</td><td>${points}</td></tr>`).join("")}</table>`;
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
    what: "a thing with an id counts, and another one says what it said before",
    selector: "#lives",
    body: score(2, 3),
    next: score(3, 4),
    found: "sure",
    at: "#lives",
  },
  {
    what: "a price with an id gets more digits",
    selector: "#keep",
    body: `<b id="keep">$999.00</b>`,
    next: `<b id="keep">$1,000.00</b>`,
    found: "sure",
    at: "#keep",
  },
  {
    what: "a key without words has an id, and its name counts",
    selector: "#keep",
    body: `<button id="keep" aria-label="Cart, 3 things">+</button>`.replace("+", sign),
    next: `<button id="keep" aria-label="Cart, 12 things">+</button>`.replace("+", sign),
    found: "sure",
    at: "#keep",
  },
  {
    what: "an id is given to a thing that says more than a number",
    selector: "#keep",
    body: `<b id="keep">12</b>`,
    next: `<b id="keep">13 days left</b>`,
    found: "not sure",
  },
  {
    what: "an id is given to another thing that has a number too",
    selector: "#keep",
    body: `<b id="keep">Ann 12</b>`,
    next: `<b id="keep">Bob 13</b>`,
    found: "not sure",
  },
  {
    what: "the numbers of a row count, and the rows have another order",
    selector: "td >> nth=1",
    body: players(["Ann", 12], ["Bob", 7]),
    next: players(["Bob", 140], ["Ann", 130]),
    found: "sure",
    at: "td >> nth=3",
  },
  {
    what: "only its number tells a row from the others, and it is gone",
    selector: "td >> nth=1",
    body: players(["Bay 1", 5], ["Bay 2", 5]),
    next: players(["Bay 2", 5]),
    found: "gone",
  },
  {
    what: "another row came that only its number tells from this one",
    selector: "td >> nth=1",
    body: players(["Order 17", 5]),
    next: players(["Order 18", 5], ["Order 17", 5]),
    found: "sure",
    at: "td >> nth=3",
  },
  {
    what: "of rows that only their numbers tell apart, none has the number that was marked",
    selector: "td >> nth=1",
    body: players(["Order 17", 5]),
    next: players(["Order 18", 5], ["Order 16", 5]),
    found: "gone",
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
  const when = isLoadedAnew ? "after a reload" : "on the same page";
  test(
    `a mark is sure only while all that was stored of its thing fits, ${when}`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageWith(cleanUp, "");
      const show = (html: string): Promise<void> =>
        page.evaluate((next) => {
          document.body.innerHTML = next;
        }, html);
      const placeNow = async (): Promise<string> => {
        const { comments } = await ask({ word: "comments" });
        const { place = "" } = comments.at(-1);
        const [said = "sure"] = /not sure|gone/.exec(place) ?? [];
        return said;
      };
      const spent = new Map<string, number>();
      let since = performance.now();
      const note = (name: string): void => {
        const now = performance.now();
        spent.set(name, (spent.get(name) ?? 0) + now - since);
        since = now;
      };
      cleanUp.defer(() => {
        const all = [...spent].map(([name, time]) => `${name} ${(time / 1000).toFixed(1)}`);
        process.stderr.write(`SEEN load ${when}: ${all.join(", ")}\n`);
      });
      for (const { what, selector, body, next, found, at } of cases) {
        note("mark");
        await show(body);
        note("show");
        await comment(page, person, selector);
        note("comment");
        await person.press("Send all");
        await person.seesNoLonger("Not sent");
        note("send");
        assert.equal(await placeNow(), "sure", what);
        note("place");
        if (isLoadedAnew) {
          await page.reload();
        }
        note("reload");
        await show(next);
        assert.equal(await valueAtLast(placeNow, found), found, what);
        note("found");
        if (at) {
          const { x, y } = (await page.locator(at).boundingBox()) ?? assert.fail();
          const isThere = async (): Promise<boolean> => {
            const mark = await person.look((root) => {
              const last = [...root.querySelectorAll(".mark .ink")].at(-1);
              const box = last?.getBoundingClientRect() ?? new DOMRect();
              return { x: box.x, y: box.y };
            });
            return Math.hypot(mark.x + outside - x, mark.y + outside - y) < 2;
          };
          assert.equal(await valueAtLast(isThere, true), true, what);
        }
      }
    },
  );
}

test(
  "a thing that counts all the time stays sure, until it is another one",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<p>Score <b id="score">8</b></p><p>Best <b id="best">8</b></p>
    <ul><li>Ann <time>9:58</time> <button>Pause</button></li><li>Bob <button>Pause</button></li></ul>
    <p>${"<i>A part of a long page</i> ".repeat(6000)}</p>`,
    );
    for (const selector of ["#score", "button >> nth=0", "time"]) {
      await comment(page, person, selector);
    }
    await person.press("Send all");
    await person.sees("Sent");
    const all = ["1", "2", "3"];
    await person.shows(all);
    await page.evaluate(() => {
      let count = 0;
      const [score, time] = [document.querySelector("#score"), document.querySelector("time")];
      const tick = () => {
        count += 1;
        if (score && time) {
          score.textContent = String(8 + count);
          time.textContent = `${9 + Math.floor(count / 60)}:${String(count % 60).padStart(2, "0")}`;
        }
        document.body.dataset.count = String(count);
        setTimeout(tick, 4);
      };
      tick();
    });
    const seen = new Set<string>();
    const countNow = (): Promise<number> =>
      page.evaluate(() => Number(document.body.dataset.count));
    while ((await countNow()) < 400) {
      seen.add((await person.numbers()).join());
    }
    assert.deepEqual([...seen], [all.join()]);
    const { comments } = await ask({ word: "comments" });
    assert.deepEqual(
      comments.map(({ place }: { place?: string }) => place),
      [undefined, undefined, undefined],
    );
    await page.evaluate(() => {
      document.querySelector("#score")?.replaceWith("9");
      document.querySelector("#best")?.setAttribute("id", "score");
      document.querySelector("#score")?.replaceChildren("8 points");
      document.querySelector("li")?.firstChild?.replaceWith("Cleo ");
    });
    await person.shows([]);
  },
);

test("a row that gets the words of another one loses its mark to that one", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const row = "<li><span>Order 17</span> <button>Open</button></li>";
  const { page, person } = await stageWith(cleanUp, `<ul>${row}</ul>`);
  await comment(page, person, "button");
  await page.evaluate((next) => {
    document.querySelector("span")?.replaceChildren("Order 18");
    document.querySelector("ul")?.insertAdjacentHTML("beforeend", next);
  }, row);
  const { y } = (await page.locator("button").last().boundingBox()) ?? assert.fail();
  const isThere = async (): Promise<boolean> => Math.abs((await person.pinAt("1")).y - y) < 2;
  assert.equal(await valueAtLast(isThere, true), true);
});

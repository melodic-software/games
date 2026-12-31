import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import type { Origin, Target } from "../core/generated/feedback-log.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { silentFilm } from "./fixtures/silent-film.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
interface Stage {
  readonly page: Page;
  readonly person: Person;
  readonly ask: Loop["ask"];
}
async function stageWith(cleanUp: AsyncDisposableStack, body: string): Promise<Stage> {
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/next");
  await page.evaluate((html) => {
    document.body.innerHTML = html;
  }, body);
  return { page, person: await personAt(page), ask };
}

async function middle(page: Page, selector: string): Promise<Point> {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, selector);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function useTool(page: Page, person: Person, name: string): Promise<void> {
  await person.press(name);
  await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
}

const nextPicture = (page: Page): Promise<unknown> =>
  page.evaluate(
    () => new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen))),
  );

type Way = (page: Page, points: readonly Point[], before: Point) => Promise<void>;
const nowhere: Point = { x: 0, y: 0 };
const byMouse: Way = async ({ mouse }, [first, ...others]) => {
  await mouse.move(first?.x ?? 0, first?.y ?? 0);
  await mouse.down();
  for (const { x, y } of others) {
    await mouse.move(x, y);
  }
  await mouse.up();
};
const byTouch: Way = async (page, points) => {
  const driver = await page.context().newCDPSession(page);
  for (const [step, point] of points.entries()) {
    const type = step === 0 ? "touchStart" : "touchMove";
    await driver.send("Input.dispatchTouchEvent", { type, touchPoints: [point] });
  }
  await driver.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
const byKeys: Way = async ({ keyboard }, points, before) => {
  let at = before;
  async function go(far: number, [less, more]: readonly [string, string]): Promise<void> {
    const key = far < 0 ? less : more;
    for (let left = Math.abs(far); left > 0; left -= left >= 16 ? 16 : 1) {
      await keyboard.press(left >= 16 ? key : `Shift+${key}`);
    }
  }
  for (const [step, { x, y }] of points.entries()) {
    await go(x - at.x, ["ArrowLeft", "ArrowRight"]);
    await go(y - at.y, ["ArrowUp", "ArrowDown"]);
    at = { x, y };
    if (step === 0) {
      await keyboard.press("Space");
    }
  }
  await keyboard.press("Space");
};
const byClicks: Way = async ({ mouse }, points) => {
  for (const { x, y } of [points[0], points.at(-1)] as Point[]) {
    await mouse.move(x, y);
    await mouse.click(x, y);
  }
};

async function comment(page: Page, person: Person, selector: string): Promise<void> {
  await useTool(page, person, "Point");
  const { x, y } = await middle(page, selector);
  await person.mark(x, y);
  await person.write("Here");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  await page.keyboard.press("Escape");
  await person.isOff("Point");
}

const cards = `<h1>Bays</h1><section id="bays"><p id="north">North</p><p id="south">South</p></section>`;
interface Told {
  readonly about: string;
  readonly target: readonly Target[];
  readonly arrowsFrom?: readonly Origin[];
}
const withoutIds = ({ about, target, arrowsFrom = [] }: Told): unknown => ({
  about,
  target: target.map(({ id: _own, ...target }) => target),
  arrowsFrom: arrowsFrom.map(({ "sf:at": _at, ...from }) => from),
});
async function lastSent(person: Person, ask: Loop["ask"]): Promise<Told> {
  await person.seesNoLonger("Not sent");
  const { comments } = await ask({ word: "comments" });
  return (await ask({ word: "comments", comment: comments.at(-1).comment })).comment;
}

suite("marks", { concurrency: 4 }, () => {
  test("each tool makes the same mark by mouse, touch, keys and clicks", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    const from = await middle(page, "#north");
    const to = await middle(page, "#south");
    const start = { x: Math.round(from.x) - 200, y: Math.round(from.y) };
    const end = { x: start.x + 120, y: Math.round(to.y) };
    const bend = { x: end.x, y: start.y };
    const cases = [
      { tool: "Point", about: /^a rectangle in #bays/, ways: [byKeys, byMouse, byTouch] },
      {
        tool: "Arrow",
        about: /^an arrow from #north, "\[North\]" to #south, "\[South\]"$/,
        ways: [byMouse, byTouch, byKeys, byClicks],
      },
      { tool: "Pen", about: /^a drawing in #bays/, ways: [byMouse, byTouch, byKeys] },
    ];
    let before = await page.evaluate(() => ({ x: innerWidth / 2, y: innerHeight / 2 }));
    for (const { tool, ways } of cases) {
      for (const way of ways) {
        await useTool(page, person, tool);
        await way(page, [start, bend, end], before);
        before = end;
        await person.sees("Add");
        await person.write("Here");
        await page.keyboard.press("Enter");
        await person.seesNoLonger("Send now");
        await page.keyboard.press("Escape");
        await person.isOff(tool);
      }
    }
    await person.press("Send all");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    const made: Told[] = [...comments];
    for (const { about, ways } of cases) {
      const [first, ...others] = made.splice(0, ways.length);
      assert.ok(first);
      assert.match(first.about, about);
      for (const other of others) {
        assert.deepEqual(withoutIds(other), withoutIds(first));
      }
    }
    assert.equal(made.length, 0);
  });

  test("an agent that reads only the ids knows which arrow is which", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    const [north, south, title] = [
      await middle(page, "#north"),
      await middle(page, "#south"),
      await middle(page, "h1"),
    ];
    await useTool(page, person, "Arrow");
    await byMouse(page, [north, south], nowhere);
    await person.sees("South");
    await byMouse(page, [title, north], nowhere);
    await person.sees("South and 1 more");
    await person.press("Send now");
    const { target, arrowsFrom = [] } = await lastSent(person, ask);
    const pathOf = ({ selector }: Pick<Target, "selector">): string | undefined =>
      selector?.find((one) => one.type === "CssSelector")?.value;
    const pairs = target.map((target) => [
      pathOf(arrowsFrom.find((from) => from["sf:at"] === target.id) ?? {}),
      pathOf(target),
    ]);
    assert.deepEqual(pairs, [
      ["#north", "#south"],
      ["html > body > h1", "#north"],
    ]);
  });

  test("a mark finds its own thing again, or nothing", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const bays = `<h1 class="c4">Bays today</h1>
      <ul>${[1, 2, 3].map((bay) => `<li>Bay ${bay} <button class="c${bay}">Free</button></li>`).join("")}</ul>
      <p><button aria-label="Close"><svg width="20" height="20"></svg></button><button aria-label="Print"><svg width="20" height="20"></svg></button></p>`;
    const { page, person } = await stageWith(cleanUp, bays);
    const wanted = [".c2", ".c4", "[aria-label=Print]"];
    for (const selector of wanted) {
      await comment(page, person, selector);
    }
    const cases: readonly {
      readonly change: string;
      readonly act: () => void;
      readonly stay: readonly string[];
    }[] = [
      { change: "nothing", act: () => undefined, stay: ["1", "2", "3"] },
      {
        change: "a row before it",
        act: () => document.querySelector("ul")?.prepend(rowOf("Bay 0")),
        stay: ["1", "2", "3"],
      },
      {
        change: "its row is gone, and the next one stands in its place",
        act: () => document.querySelector(".c2")?.parentElement?.remove(),
        stay: ["2", "3"],
      },
      {
        change: "the page is built again in another order",
        act: () => {
          const { body } = document;
          const { innerHTML } = body;
          body.innerHTML = innerHTML;
          document.querySelector("ul")?.append(document.querySelector(".c2")?.parentElement ?? "");
          document.querySelector("p")?.prepend(document.querySelector("[aria-label=Print]") ?? "");
        },
        stay: ["1", "2", "3"],
      },
      {
        change: "its row is there twice, and neither stands at the old place",
        act: () => {
          document.querySelector("ul")?.prepend(rowOf("Bay 0"));
          const row = document.querySelector(".c2")?.parentElement;
          row?.replaceWith(row.cloneNode(true), row.cloneNode(true));
        },
        stay: ["2", "3"],
      },
      {
        change: "other words in the same elements",
        act: () => {
          for (const node of document.querySelectorAll("li")) {
            node.firstChild?.replaceWith(`Gate ${node.textContent?.at(4)} `);
          }
          document.querySelector("h1")?.replaceChildren("Bays tomorrow");
        },
        stay: ["3"],
      },
    ];
    for (const { change, act, stay } of cases) {
      await page.evaluate((html) => {
        document.body.innerHTML = html;
        Object.assign(globalThis, {
          rowOf(name: string) {
            const row = document.createElement("li");
            row.innerHTML = `${name} <button>Free</button>`;
            return row;
          },
        });
      }, bays);
      await page.evaluate(act);
      await nextPicture(page);
      await person.shows(stay).catch((error) => assert.fail(`${change}: ${error}`));
      for (const number of stay) {
        const { x, y } =
          (await page.locator(wanted[Number(number) - 1] ?? "").boundingBox()) ?? assert.fail();
        const pin = await person.pinAt(number);
        assert.ok(Math.hypot(pin.x - x, pin.y - y) < 2, `${change}: ${number}`);
      }
    }
  });

  test("a thing without words belongs to its row", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const icon = `<svg width="20" height="20"></svg>`;
    const keys: readonly ((place: number) => string)[] = [
      () => `<button aria-label="Delete">${icon}</button>`,
      () => `<button>${icon}</button>`,
      () => `<input type="checkbox">`,
      (place) => `<button id="delete-${place}">Delete</button>`,
    ];
    const tableOf = (bays: readonly string[]): string =>
      `<table>${bays.map((bay, place) => `<tr><td>${bay}</td>${keys.map((key) => `<td class="${bay}">${key(place)}</td>`).join("")}</tr>`).join("")}</table>`;
    const { page, person, ask } = await stageWith(cleanUp, tableOf(["North", "South", "West"]));
    for (const place of keys.keys()) {
      await comment(page, person, `td.South >> nth=${place} >> button, input`);
    }
    const show = async (bays: readonly string[]): Promise<void> => {
      await page.evaluate((html) => {
        document.body.innerHTML = html;
      }, tableOf(bays));
    };
    const all = ["1", "2", "3", "4"];
    await show(["North", "West"]);
    await person.shows([]);
    await show(["South", "West", "North"]);
    await person.shows(all);
    const row = (await page.locator("tr").first().boundingBox()) ?? assert.fail();
    for (const number of all) {
      const { y } = await person.pinAt(number);
      assert.ok(y >= row.y - 2 && y < row.y + row.height, number);
    }
    await person.press("Send all");
    await person.sees("Sent");
    const { comments } = await ask({ word: "comments" });
    for (const { about } of comments) {
      assert.match(about, /South/);
    }
  });

  test("a key without words is called what a screen reader calls it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const picture = (more: string): string => `<img width="20" height="20" ${more}>`;
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<p id="crane">Crane 4 <span data-private>Marzipan</span></p>
      <p><button>${picture('alt="Delete"')}</button></p>
      <p><button aria-labelledby="crane">${picture("")}</button></p>
      <p><button aria-label="Print">${picture('alt="Marzipan" data-private')}</button></p>
      <p><button>${picture('alt="Marzipan" data-private')}</button></p>`,
    );
    for (const place of [0, 1, 2, 3]) {
      await comment(page, person, `button >> nth=${place}`);
    }
    await person.press("Send all");
    await person.sees("Sent");
    const { comments } = await ask({ word: "comments" });
    const names = comments.map(
      ({ about }: { about: string }) => /button "([^"]*)"/.exec(about)?.[1],
    );
    assert.deepEqual(names, ["Delete", "Crane 4", "Print", undefined]);
    assert.equal(JSON.stringify(comments).includes("Marzipan"), false);

    await person.shows(["1", "2", "3", "4"]);
    await page
      .locator("img")
      .first()
      .evaluate((one: HTMLImageElement) => {
        one.alt = "Copy";
      });
    await person.shows(["2", "3", "4"]);
  });

  test("a mark does not go on to what a list puts into its place", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const bays = ["North", "South", "West"].map(
      (bay) => `<div><span>${bay}</span> <a href="#">Open</a></div>`,
    );
    const { page, person } = await stageWith(cleanUp, `<h1>Bays</h1>${bays.join("")}`);
    await comment(page, person, "div >> nth=1 >> a");
    const show = async (names: readonly string[]): Promise<void> => {
      await page.evaluate((list) => {
        for (const [place, one] of document.querySelectorAll("span").entries()) {
          one.textContent = list[place] ?? "";
        }
      }, names);
    };
    await show(["West", "East", "Top"]);
    await person.sees("Its place is not sure");
    await person.shows([]);
    await show(["South", "East", "Top"]);
    await person.shows(["1"]);
    const { y } = (await page.locator("a").first().boundingBox()) ?? assert.fail();
    assert.ok(Math.abs((await person.pinAt("1")).y - y) < 2);
  });

  test("a place that is not sure is said, and not guessed", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const picture = (name: string): string =>
      `<img alt="${name}" style="width: 20px; height: 20px">`;
    const cases: readonly {
      readonly what: string;
      readonly selector: string;
      readonly body: string;
      readonly next: string;
    }[] = [
      {
        what: "a key without a name has another one before it",
        selector: "button >> nth=1",
        body: "<p><button></button><button></button></p>",
        next: "<p><button></button><button></button><button></button></p>",
      },
      {
        what: "two rows say the same",
        selector: "li >> nth=1",
        body: "<ul><li>Bay</li><li>Bay</li></ul>",
        next: "<ul><li>Bay</li><li>Bay</li><li>Bay</li></ul>",
      },
    ];
    const { page, person, ask } = await stageWith(cleanUp, "");
    const isUnsure = async (what: string): Promise<void> => {
      await person.sees("Its place is not sure");
      assert.deepEqual(await person.numbers(), [], what);
      const { comments } = await ask({ word: "comments" });
      assert.match(comments.at(-1).place, /not sure/, what);
    };
    const sendMarkOn = async (selector: string): Promise<void> => {
      await comment(page, person, selector);
      await person.showsNumbers();
      await person.press("Send all");
      await person.seesNoLonger("Send all");
      assert.equal((await ask({ word: "comments" })).comments.at(-1).place, undefined);
    };
    const show = (html: string): Promise<void> =>
      page.evaluate((next) => {
        document.body.innerHTML = `<style>button { width: 30px; height: 30px }</style>${next}`;
      }, html);
    for (const { what, selector, body, next } of cases) {
      await show(body);
      await sendMarkOn(selector);
      await show(next);
      await isUnsure(what);
      await show("");
      await person.seesNoLonger("Its place is not sure");
    }

    await show(`<p>${picture("North")}${picture("South")}</p>`);
    await sendMarkOn("img >> nth=1");
    await page.locator("img").evaluateAll((all) => all.at(-1)?.setAttribute("alt", "West"));
    await isUnsure("the same picture shows something else");
    await show("");
    await person.seesNoLonger("Its place is not sure");

    await show("<ul><li>Bay 1 <time>10:00</time> <button>Free</button></li><li>Bay 2</li></ul>");
    await sendMarkOn("button");
    await page.locator("time").evaluate((clock) => clock.replaceChildren("10:01"));
    await isUnsure("a clock ticks in its row");
    await person.press("Show the place");
    await person.showsNumbers();
  });

  test("a stroke stays on its things while the page scrolls", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const rows = Array.from({ length: 40 }, (_, row) => `<p id="row-${row}">Row ${row}</p>`);
    const { page, person, ask } = await stageWith(cleanUp, rows.join(""));
    await useTool(page, person, "Arrow");
    const { x, y } = await middle(page, "#row-2");
    await page.mouse.click(x, y);
    await page.mouse.wheel(0, 900);
    await page.waitForFunction(() => scrollY > 800);
    const to = await middle(page, "#row-25");
    await page.mouse.move(to.x, to.y);
    await page.mouse.click(to.x, to.y);
    await person.press("Send now");
    const { about } = await lastSent(person, ask);
    assert.match(about, /^an arrow from #row-2, .+ to #row-25, /);
  });

  test("a rectangle around words is about their paragraph", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<h1>Bays</h1><p id="first">Bay one is free</p><p id="second">Bay two is free</p>`,
    );
    const { x, y, height } = (await page.locator("#second").boundingBox()) ?? assert.fail();
    await useTool(page, person, "Point");
    await byMouse(
      page,
      [
        { x: x - 4, y: y - 4 },
        { x: x + 160, y: y + height + 4 },
      ],
      nowhere,
    );
    await person.press("Send now");
    const { about } = await lastSent(person, ask);
    assert.match(about, /around #second$/);
    assert.doesNotMatch(about, /\[/);
  });

  test("a rectangle means what it is around, or what it holds", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<style>#bays { display: flex; gap: 20px } p { width: 100px; height: 60px }</style>
      <div id="bays">${[1, 2, 3, 4].map((bay) => `<p id="bay-${bay}">Bay ${bay}</p>`).join("")}</div>`,
    );
    const { x, y } = (await page.locator("#bay-1").boundingBox()) ?? assert.fail();
    await useTool(page, person, "Point");
    const aboutRectangle = async (right: number): Promise<string> => {
      const corners = [
        { x: x - 5, y: y - 5 },
        { x: x + right, y: y + 65 },
      ];
      await byMouse(page, corners, nowhere);
      await person.sees("Add");
      await person.write("Here");
      await page.keyboard.press("Control+Enter");
      return (await lastSent(person, ask)).about;
    };
    assert.match(await aboutRectangle(105), /^a rectangle in #bay-1, "\[Bay 1\]"$/);
    const barelyTheThird = 260;
    assert.match(
      await aboutRectangle(barelyTheThird),
      /^a rectangle in .* around #bay-1 and #bay-2$/,
    );
  });

  test("a touch that the browser takes back draws nothing", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    const { x, y } = await middle(page, "#north");
    await useTool(page, person, "Pen");
    const driver = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchCancel", across = 0) =>
      driver.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchCancel" ? [] : [{ x: x + across, y }],
      });
    const isDrawn = (): Promise<boolean> =>
      person.look((root) => Boolean(root.querySelector(".drawing .ink")?.getAttribute("d")));
    await touch("touchStart");
    await touch("touchMove", 60);
    assert.equal(await isDrawn(), true);
    await touch("touchCancel");
    assert.equal(await isDrawn(), false);
    await page.mouse.move(x + 90, y);
    assert.equal(await isDrawn(), false, "the next pointer does not go on with it");
  });

  test("a mark names the part of a chart and of a web component", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<svg id="chart" width="200" height="100"><rect width="40" height="100"/><rect x="60" width="40" height="100"/><text x="110" y="50">Bays</text></svg>
      <div><x-card></x-card></div><div><x-card></x-card></div>`,
    );
    await page.evaluate(() => {
      for (const [place, card] of document.querySelectorAll("x-card").entries()) {
        const name = ["North", "South"][place];
        card.attachShadow({
          mode: "open",
        }).innerHTML = `<span>${name}</span> <button>Move</button><button>Remove</button>`;
      }
    });
    for (const selector of ["#chart rect >> nth=1", "x-card >> nth=1 >> button >> nth=1"]) {
      await comment(page, person, selector);
    }
    await person.press("Send all");
    await person.sees("Sent");
    const { comments } = await ask({ word: "comments" });
    const [chart, card] = comments.map(({ about }: Told) => about);
    assert.match(chart, /^a point in #chart, .* on #chart > rect:nth-of-type\(2\)$/);
    assert.match(
      card,
      /^a point in .*x-card, "South MoveRemove" on .*x-card >>> button:nth-of-type\(2\)$/,
    );

    await page.evaluate(() =>
      document.querySelector("div")?.before("Bay ", document.createElement("div")),
    );
    await person.shows(["1", "2"]);
    const first = page.locator("x-card >> nth=1 >> span");
    await first.evaluate((one) => one.replaceChildren("West"));
    await person.sees("Its place is not sure");
    await person.shows(["1"]);
  });

  test("the editor leaves an arrow in view in a narrow window", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(
      cleanUp,
      `<style>p { width: 90px; margin: 0 0 0 200px } #from { margin: 230px 0 0 }</style>
      <div style="height: 200px"></div><p id="to">To</p><p id="from">From</p>`,
    );
    await page.setViewportSize({ width: 360, height: 740 });
    await useTool(page, person, "Arrow");
    const [from, to] = [await middle(page, "#from"), await middle(page, "#to")];
    for (const [start, end] of [
      [from, to],
      [to, from],
    ] as const) {
      await byMouse(page, [start, end], nowhere);
      await person.sees("Add");
      const editor = await person.look((root) => {
        const { left, right, top, bottom } =
          root.querySelector(".editor")?.getBoundingClientRect() ?? new DOMRect();
        return { left, right, top, bottom };
      });
      const steps = Array.from({ length: 101 }, (_, step) => step / 100);
      const covered = steps.filter((part) => {
        const [x, y] = [start.x + (end.x - start.x) * part, start.y + (end.y - start.y) * part];
        return x > editor.left && x < editor.right && y > editor.top && y < editor.bottom;
      });
      assert.equal(covered.length, 0, JSON.stringify({ start, end, editor }));
      await page.keyboard.press("Escape");
      await person.seesNoLonger("Add");
    }
  });

  test("a click means what the person sees there", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<style>:disabled { pointer-events: none }</style><button id="pay" disabled>Pay</button>
      <div style="position: relative"><p id="under">Under a layer</p><a href="#" style="position: absolute; inset: 0"></a></div>`,
    );
    for (const selector of ["#pay", "#under"]) {
      await comment(page, person, selector);
    }
    await person.press("Send all");
    await person.sees("Sent");
    const { comments } = await ask({ word: "comments" });
    assert.deepEqual(
      comments.map(({ about }: Told) => about),
      ['#pay, "[Pay]"', '#under, "[Under a layer]"'],
    );
  });

  test("a mark goes with a thing that a script moves in an animation", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    await comment(page, person, "#south");
    await page.evaluate(async () => {
      const [north, south] = ["#north", "#south"].map((one) => document.querySelector(one));
      const far = (south?.getBoundingClientRect().y ?? 0) - (north?.getBoundingClientRect().y ?? 0);
      north?.before(south ?? "");
      await south?.animate([{ translate: `0 ${far}px` }, {}], 200).finished;
    });
    await nextPicture(page);
    const { x, y } = (await page.locator("#south").boundingBox()) ?? assert.fail();
    const pin = await person.pinAt("1");
    assert.ok(Math.hypot(pin.x - x, pin.y - y) < 2, JSON.stringify({ pin, x, y }));
  });

  test("a mark stays on a thing that only a script moves", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    await comment(page, person, "#south");
    const isAtMark = async (): Promise<boolean> => {
      const { x, y } = (await page.locator("#south").boundingBox()) ?? assert.fail();
      const pin = await person.pinAt("1");
      return Math.hypot(pin.x - x, pin.y - y) < 4;
    };
    const move = (far: number, duration: number): Promise<void> =>
      page.locator("#south").evaluate(
        (south, [to, time]) => {
          south.animate([{}, { translate: `${to}px 0` }], { duration: time, fill: "forwards" });
        },
        [far, duration] as const,
      );
    await move(150, 100);
    assert.equal(await valueAtLast(isAtMark, true), true, "it has arrived");
    await move(3000, 60_000);
    await page.waitForFunction(
      () => (document.querySelector("#south")?.getBoundingClientRect().x ?? 0) > 200,
    );
    assert.equal(await valueAtLast(isAtMark, true), true, "it is still on its way");
  });

  test("a mark hides with its place, and the list leads there", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(
      cleanUp,
      `<h1>Bays</h1>
      <div id="list" style="height: 90px; width: 300px; overflow: auto; border: 1px solid"><button id="save">Save</button><div style="height: 600px"></div></div>
      <details open><summary>More</summary><p><button id="more">More of it</button></p></details>
      <div id="cover" hidden style="position: absolute; inset: 0 0 auto; height: 400px"></div>
      <dialog><h2>Really?</h2></dialog><div style="height: 2000px"></div>`,
    );
    for (const selector of ["#save", "#more"]) {
      await comment(page, person, selector);
    }
    const [save, more] = ["1", "2"];
    await person.shows([save, more]);

    const cover = (style: string): Promise<void> =>
      page.locator("#cover").evaluate((one: HTMLElement, look) => {
        one.hidden = look === "";
        one.style.background = look;
      }, style);
    await cover("white");
    await person.shows([]);
    await cover("");
    await person.shows([save, more]);
    await page.locator("#cover").evaluate((one: HTMLElement) => {
      one.hidden = false;
      one.style.background = "";
    });
    await nextPicture(page);
    await person.shows([save, more]);
    await cover("");

    await page.locator("dialog").evaluate((one: HTMLDialogElement) => one.showModal());
    await person.shows([]);
    await page.locator("dialog").evaluate((one: HTMLDialogElement) => one.close());
    await person.shows([save, more]);

    await page.locator("#list").evaluate((one) => one.scrollTo(0, 300));
    await person.shows([more]);
    await person.press("Show the place");
    await person.shows([save, more]);
    await page.locator("details").evaluate((one: HTMLDetailsElement) => {
      one.open = false;
    });
    await person.shows([save]);
    await person.press("Show the place");
    await person.shows([save, more]);
    await page.evaluate(() => scrollTo(0, 1500));
    await person.shows([]);
    await person.press("Show the place");
    await person.shows([save, more]);
    assert.ok((await page.evaluate(() => scrollY)) < 800, "the page went back up");

    await page.locator("#save").evaluate((one) => one.remove());
    await person.sees("Its place is gone");
    assert.deepEqual(await person.numbers(), [more]);
  });

  test("the list leads into a frame", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/prototype");
    const person = await personAt(page);
    const frame = page.frames().at(-1) ?? assert.fail();
    await useTool(page, person, "Point");
    const { x, y } = await middle(page, "iframe >> internal:control=enter-frame >> #save");
    await person.mark(x, y);
    await person.write("Here");
    await page.keyboard.press("Enter");
    await person.seesNoLonger("Send now");
    await page.evaluate(() => {
      document.body.style.paddingBottom = "3000px";
      scrollTo(0, 2000);
    });
    await person.press("Show the place");
    await page.waitForFunction(() => scrollY < 400);
    await person.seesNoKey("Show the place");
    await frame.evaluate(() => {
      document.body.style.paddingBottom = "2000px";
      scrollTo(0, 1000);
    });
    await person.press("Show the place");
    await frame.waitForFunction(() => scrollY < 400);
  });

  test("a mark on a film stops it, and belongs to its time", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<h1>Film</h1><div style="position: relative; width: 320px"><video id="film" muted src="${silentFilm()}" style="display: block; width: 320px; height: 180px; background: #345"></video><div style="position: absolute; inset: 0"></div></div>`,
    );
    const film = page.locator("#film");
    const isAt = (seconds: number): Promise<unknown> =>
      page.waitForFunction(
        (wanted) => Math.abs((document.querySelector("video")?.currentTime ?? 0) - wanted) < 0.02,
        seconds,
      );
    await film.evaluate(async (one: HTMLVideoElement) => {
      one.currentTime = 2;
      await one.play();
    });
    await comment(page, person, "#film");
    assert.equal(await film.evaluate((one: HTMLVideoElement) => one.paused), true);
    const time = await film.evaluate((one: HTMLVideoElement) => one.currentTime);
    await person.shows(["1"]);
    await film.evaluate((one: HTMLVideoElement) => {
      one.currentTime = 5;
    });
    await person.shows([]);
    await person.press("Show the place");
    await isAt(time);
    await person.shows(["1"]);
    await person.press("Send all");
    await person.sees("Sent");
    assert.equal(
      (await lastSent(person, ask)).about,
      `a point in #film at ${Number(time.toFixed(2))} s`,
    );
  });

  test(
    "a page that is zoomed changes neither where marks are nor how large the tool is",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(
        cleanUp,
        `${cards}<dialog style="zoom: 2"><button id="yes">Yes</button></dialog>`,
      );
      const isUnzoomed = (): Promise<unknown> =>
        page.waitForFunction(
          () =>
            document.querySelector("[data-screen-feedback]")?.currentCSSZoom.toFixed(3) === "1.000",
        );
      const widthOfPanel = (): Promise<number> =>
        person.look((root) => root.querySelector(".desk")?.getBoundingClientRect().width ?? 0);
      const width = await widthOfPanel();
      const isDrawnAround = async (selector: string): Promise<void> => {
        const { x, y } = (await page.locator(selector).boundingBox()) ?? assert.fail();
        const drawn = await person.look((root) =>
          [...root.querySelectorAll(".mark .ink")].map((one) => {
            const { left, top } = one.getBoundingClientRect();
            return { x: left, y: top };
          }),
        );
        const isNear = (one: Point): boolean => Math.hypot(one.x - x, one.y - y) < 9;
        assert.ok(drawn.some(isNear), JSON.stringify({ selector, x, y, drawn }));
        assert.ok(Math.abs((await widthOfPanel()) - width) < 1, selector);
      };
      for (const zoom of ["1.5", "0.8"]) {
        await page.evaluate((next) => {
          document.documentElement.style.zoom = next;
        }, zoom);
        await isUnzoomed();
        await comment(page, person, "#south");
        await isDrawnAround("#south");
      }
      await page.locator("dialog").evaluate((one: HTMLDialogElement) => one.showModal());
      await isUnzoomed();
      await comment(page, person, "#yes");
      await isDrawnAround("#yes");
    },
  );

  test("a mark stays on its place in a picture of any size", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(
      cleanUp,
      `<h1>Map</h1><canvas id="map" width="200" height="100" style="display: block; width: 300px; height: 300px; padding: 10px; border: 5px solid; object-fit: contain; object-position: 0 100%; background: #dde"></canvas>`,
    );
    const box = (await page.locator("#map").boundingBox()) ?? assert.fail();
    const pictureAtLowerEdge = { x: box.x + 15, y: box.y + 15 + 150 };
    const place = { x: pictureAtLowerEdge.x + 75, y: pictureAtLowerEdge.y + 37 };
    await useTool(page, person, "Point");
    await person.mark(place.x, place.y);
    await person.write("Here");
    await page.keyboard.press("Enter");
    await person.shows(["1"]);
    await page.locator("#map").evaluate((one: HTMLElement) => {
      one.style.width = "600px";
      one.style.objectPosition = "50% 0";
    });
    await nextPicture(page);
    const pin = await person.pinAt("1");
    const besidePoint = 11;
    const wanted = { x: box.x + 15 + 150 - besidePoint, y: box.y + 15 + 75 - besidePoint };
    assert.ok(Math.hypot(pin.x - wanted.x, pin.y - wanted.y) < 3, JSON.stringify({ pin, wanted }));
  });

  test("words that are selected are the mark, also after they moved", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      "<p>Gates open late.</p><p>Three <b>parcels wait</b> for a bay. Two parcels left.</p>",
    );
    const select = async (from: string, to: string): Promise<void> => {
      const [start, end] = [
        (await page.getByText(from).boundingBox()) ?? assert.fail(),
        (await page.getByText(to).boundingBox()) ?? assert.fail(),
      ];
      await page.mouse.move(start.x + 1, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width, end.y + end.height / 2);
      await page.mouse.up();
    };
    await select("parcels wait", "parcels wait");
    await person.press("Point");
    await person.sees("parcels wait");
    await person.write("How many?");
    await page.keyboard.press("Enter");
    await person.shows(["1"]);
    const before = await person.pinAt("1");
    await page.evaluate(() => document.body.prepend(document.createElement("hr")));
    await nextPicture(page);
    assert.ok((await person.pinAt("1")).y > before.y);
    await person.press("Send all");
    await person.sees("Sent");
    const { about, target } = await lastSent(person, ask);
    assert.equal(about, '"[parcels wait]"');
    assert.deepEqual(
      target[0]?.selector?.map(({ type }) => type),
      ["TextQuoteSelector"],
    );
  });

  test("a comment gets more marks, and gives the last one back", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    const [north, south, title] = [
      await middle(page, "#north"),
      await middle(page, "#south"),
      await middle(page, "h1"),
    ];
    await useTool(page, person, "Point");
    await page.mouse.move(north.x, north.y);
    await page.mouse.down();
    await page.mouse.move(south.x + 90, south.y);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await person.mark(north.x, north.y);
    await person.sees("North");
    await person.write("Same width");
    await person.press("Mark");
    await person.write(", please");
    await person.mark(south.x, south.y);
    await person.sees("North and 1 more");
    await page.keyboard.down("Shift");
    await person.mark(title.x, title.y);
    await page.keyboard.up("Shift");
    await person.sees("North and 2 more");
    await person.shows(["1", "1", "1"]);
    assert.equal(await person.words("Comment"), "Same width, please");
    await person.press("Undo the last mark");
    await person.sees("North and 1 more");
    await person.shows(["1", "1"]);
    await person.press("Send now");
    assert.equal((await lastSent(person, ask)).about, '#north, "[North]"; #south, "[South]"');
  });

  test("words that come late find all that was clicked meanwhile", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(
      cleanUp,
      `<style>h1, p { width: 120px }</style>${cards}`,
    );
    const [north, south, title] = [
      await middle(page, "#north"),
      await middle(page, "#south"),
      await middle(page, "h1"),
    ];
    await useTool(page, person, "Point");
    await person.mark(north.x, north.y);
    await person.mark(south.x, south.y);
    await person.sees("North and 1 more");
    await person.mark(title.x, title.y);
    await person.sees("North and 2 more");
    await person.press("Undo the last mark");
    await person.sees("North and 1 more");
    await page.keyboard.insertText("Both are too narrow");
    assert.equal(await person.words("Comment"), "Both are too narrow");
    await person.press("Send now");
    await person.seesNoLonger("Not sent");
    const { comments } = await ask({ word: "comments" });
    assert.equal(comments.length, 1);
    assert.equal(comments[0].about, '#north, "[North]"; #south, "[South]"');
  });

  test("a busy page gets no click that came after the choice of a tool", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(
      cleanUp,
      '<button id="save" onclick="this.dataset.pressed = true">Save</button>',
    );
    const key = await person.look((root) => {
      const { x, y } = root.querySelector(".icon-spot")?.getBoundingClientRect() ?? new DOMRect();
      return { x: x + 2, y: y + 2 };
    });
    const save = await middle(page, "#save");
    const driver = await page.context().newCDPSession(page);
    const click = ({ x, y }: Point): Promise<unknown>[] =>
      (["mousePressed", "mouseReleased"] as const).map((type) =>
        driver.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }),
      );
    await page.evaluate(() => {
      setTimeout(() => {
        const end = performance.now() + 500;
        let now = 0;
        while (now < end) {
          now = performance.now();
        }
      });
    });
    await Promise.all([...click(key), ...click(save)]);
    await person.sees("Send now");
    assert.equal(await page.locator("#save").getAttribute("data-pressed"), null);
  });

  test("the next mark can be under the editor", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(
      cleanUp,
      '<div style="height: 200px"></div><button id="save">Save</button>',
    );
    await useTool(page, person, "Point");
    const { x, y } = await middle(page, "#save");
    await person.mark(x, y);
    await person.sees("Save");
    const field = await person.look((root) => {
      const box = root.querySelector(".editor textarea")?.getBoundingClientRect() ?? new DOMRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    });
    await page.evaluate((box) => {
      const under = Object.assign(document.createElement("button"), { textContent: "Under it" });
      under.style.cssText = `position: absolute; left: ${box.x}px; top: ${box.y + scrollY}px; width: ${box.width}px; height: ${box.height}px`;
      document.body.append(under);
    }, field);
    await person.press("Mark");
    await page.mouse.click(field.x + field.width / 2, field.y + field.height / 2);
    await person.sees("Save and 1 more");
    assert.equal(await person.look((root) => root.querySelector("[data-aside]")), null);
  });
});
declare const rowOf: (name: string) => Element;

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { snapshotsOf } from "../core/files.ts";
import { storeIn } from "./find-store.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { pressTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";
import { folderStorage } from "./folder-storage.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
interface Stage {
  readonly state: string;
  readonly page: Page;
  readonly person: Person;
  readonly ask: Loop["ask"];
  readonly run: Loop["run"];
}
async function stageAt(cleanUp: AsyncDisposableStack, path: string): Promise<Stage> {
  const { open, ask, run, state } = await openLoop(cleanUp);
  const page = await open(path);
  return { page, person: await personAt(page), ask, run, state };
}
async function actionsStored({ ask, state }: Stage): Promise<string> {
  await ask({ word: "close" });
  const all = join(state, "screen-feedback");
  const [folder = ""] = readdirSync(all);
  const { log: path } = storeIn(join(all, folder));
  const isFree = async (): Promise<boolean> => {
    try {
      using _storage = folderStorage(path);
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(await valueAtLast(isFree, true), true);
  using storage = folderStorage(path);
  const { events } = await storage.load();
  return JSON.stringify(
    events.flatMap((event) =>
      event.type === "sent"
        ? event.batch.first.items.flatMap((item) =>
            snapshotsOf(item).flatMap((one) => one["sf:snapshot"].actions ?? []),
          )
        : [],
    ),
  );
}
async function fill(page: Page, body: string): Promise<void> {
  await page.evaluate((html) => {
    document.body.innerHTML = html;
  }, body);
}
async function add(page: Page, body: string): Promise<void> {
  await page.evaluate((html) => document.body.insertAdjacentHTML("afterbegin", html), body);
}
async function markThing(page: Page, person: Person, selector: string): Promise<void> {
  if (!(await page.evaluate(() => getComputedStyle(document.body).cursor === "crosshair"))) {
    await person.press("Point");
  }
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, selector);
  await person.mark(box.x + box.width / 2, box.y + box.height / 2);
}
async function sent({ page, person, ask }: Stage): Promise<Told> {
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Add");
  await person.seesNoLonger("Not sent");
  const { comments } = await ask({ word: "comments" });
  return (await ask({ word: "comments", comment: comments.at(-1).comment })).comment;
}
interface Told {
  readonly details: {
    readonly breadcrumbs: readonly string[];
    readonly leftOut?: readonly string[];
    readonly browser?: Readonly<Record<string, unknown>>;
  };
  readonly text: string;
}
const withoutTimes = ({ details }: Told): string[] =>
  details.breadcrumbs.map((one) =>
    one.replace(/^\S+Z /, "").replaceAll(/127\.0\.0\.1:\d+/g, "site"),
  );

suite("technical details", { concurrency: 4 }, () => {
  test(
    "the agent gets what went before, over a reload, without what was typed",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await stageAt(cleanUp, "/page");
      const { page, person } = stage;
      await page.click("#save");
      await page.click("#note");
      await page.keyboard.type("Marzipan");
      await page.keyboard.press("Enter");
      await page.evaluate(async () => {
        setTimeout(() => {
          document.querySelector("label")?.remove();
          throw new Error(`No parcel Marzipan. {"name":"Omar"}`);
        });
        await fetch("/lost/Marzipan?token=abc", { method: "POST", body: "Marzipan" });
      });
      await markThing(page, person, "h1");
      const first = await sent(stage);
      assert.deepEqual(withoutTimes(first), [
        "opened http://site/page",
        'clicked #save, "[Save]"',
        'clicked #note, input "Note"',
        'typed in #note, input "Note"',
        "pressed Enter",
        'page error: Error: No parcel …. {"…"}',
        "failed request: POST http://site/lost/hidden 404",
      ]);
      assert.equal(JSON.stringify(first).includes("Marzipan"), false);

      await page.reload();
      await person.sees("Sent");
      await markThing(page, person, "h1");
      const { details } = await sent(stage);
      assert.match(details.breadcrumbs.at(-1) ?? "", / opened .*\/page$/);
      assert.equal(details.breadcrumbs.length, first.details.breadcrumbs.length + 1);
      assert.deepEqual(Object.keys(details.browser ?? {}), [
        "name",
        "platform",
        "language",
        "colorScheme",
        "zoom",
      ]);
    },
  );

  test(
    "a field in a web component is told as typed in, and is found again",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await stageAt(cleanUp, "/next");
      const { page, person } = stage;
      await page.evaluate(() => {
        document.body.innerHTML = '<h1>Ship</h1><sign-in id="gate"></sign-in>';
        const root = document.querySelector("#gate")?.attachShadow({ mode: "open" });
        if (root) {
          root.innerHTML = '<input id="word" type="password"><button id="go">Go</button>';
        }
      });
      await page.locator("#word").pressSequentially("ab cd");
      await page.keyboard.press("Backspace");
      await page.click("#go");
      await markThing(page, person, "h1");
      const words = withoutTimes(await sent(stage)).slice(1);
      assert.deepEqual(words, ["typed in #gate >>> input", 'clicked #gate >>> button, "[Go]"']);
      const [, outside = "", inside = ""] = /(#\w+) >>> (\w+),/.exec(words[1] ?? "") ?? [];
      const found = await page.evaluate(
        ([host, part]) => document.querySelector(host)?.shadowRoot?.querySelector(part)?.id,
        [outside, inside] as const,
      );
      assert.equal(found, "go");
    },
  );

  test("words that were typed are in no URL, also when they open a page", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/next");
    const { page, person } = stage;
    await fill(
      page,
      `<h1>Ship</h1><input id="find"><div id="letter" contenteditable></div>
      <select id="bay"><option>None<option>Granite</select>`,
    );
    await page.fill("#find", "Marzipan");
    await page.click("#letter");
    await page.keyboard.type("Kestrel");
    await page.focus("#bay");
    await page.keyboard.type("Granite");
    await page.evaluate(() => history.pushState(null, "", "/lost/Marzipan/Kestrel/Granite"));
    await page.click("h1");
    await page.evaluate(() => {
      location.href = "/lost/Kestrel";
    });
    await page.waitForURL("**/lost/Kestrel");
    await fill(page, '<h1>Lost</h1><button id="back">Back</button>');
    await page.click("#back");
    await markThing(page, person, "h1");
    const words = withoutTimes(await sent(stage)).join("\n");
    assert.match(words, /opened http:\/\/site\/lost\/hidden\/hidden\/hidden\n/);
    assert.match(words, /opened http:\/\/site\/lost\/hidden\n/);
    const actions = await actionsStored(stage);
    assert.match(actions, /"click".*\/lost\/hidden/);
    assert.doesNotMatch(actions, /Marzipan|Kestrel|Granite\b(?!")/);
  });

  test("words that were typed are in no URL of another tab", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/page");
    await stage.page.click("#note");
    await stage.page.keyboard.type("Marzipan");
    const opens = stage.page.waitForEvent("popup");
    await stage.page.evaluate(() => void window.open("/lost/Marzipan"));
    const page = await opens;
    await page.waitForSelector("[data-screen-feedback]");
    await fill(page, "<h1>Lost</h1>");
    const there = { ...stage, page, person: await personAt(page) };
    await markThing(page, there.person, "h1");
    assert.deepEqual(withoutTimes(await sent(there)), ["opened http://site/lost/hidden"]);
  });

  test("nothing private and no written text is in the names of things", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/next");
    const { page, person } = stage;
    await fill(
      page,
      `<h1>Ship</h1><p id="own" data-private>Marzipan</p>
      <select id="month" autocomplete="cc-exp-month"><option>1<option>Marzipan</select>
      <select id="bay"><option>Bay A<option>Bay B</select>
      <div id="letter" contenteditable>Marzipan</div><ul><li contenteditable>Marzipan <button>Go</button></li></ul>
      <input type="password" id="pass">`,
    );
    for (const selector of ["#own", "#letter", "li button"]) {
      await page.click(selector);
    }
    await page.click("#letter");
    await page.keyboard.type("Marzipan");
    await page.click("#pass");
    await page.keyboard.type("Marzipan");
    for (const [selector, option] of [
      ["#month", "Marzipan"],
      ["#bay", "Bay B"],
    ] as const) {
      await page.focus(selector);
      await page.keyboard.type(option);
      await page.keyboard.press("Tab");
    }
    await markThing(page, person, "h1");
    const told = await sent(stage);
    const words = withoutTimes(told).join("\n");
    assert.doesNotMatch(JSON.stringify(told), /Marzipan/);
    assert.match(words, /typed in #letter\n/);
    assert.match(words, /typed in #pass/);
    assert.match(words, /chose a value in #month/);
    assert.match(words, /chose "Bay B" in #bay/);
  });

  test("labels, drags, keys and frames are told as one action each", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/prototype");
    const { page, person } = stage;
    const frame = page.frames().at(-1);
    await frame?.click("#save");
    await frame?.fill("#note", "Marzipan");
    await frame?.evaluate(() => {
      setTimeout(() => {
        throw new Error("No parcel Marzipan");
      });
    });
    await add(
      page,
      `<label id="late"><input type="checkbox" id="is-late"> Late</label>
      <p id="north">North</p><p id="south">South</p>
      <div><button id="filter">Filter</button><ul><li id="order">Order 7 <button id="remove" aria-label="Remove">×</button></li></ul></div>
      <button id="long" aria-label="All orders">${"Packed. ".repeat(12)}</button><div id="all">${"Packed. ".repeat(12)}</div>`,
    );
    for (const selector of ["#filter", "#remove", "#order", "#long", "#all"]) {
      await page.click(selector, { position: { x: 3, y: 3 } });
    }
    await page.click("#late", { position: { x: 30, y: 8 } });
    const [from, to] = [
      await page.locator("#north").boundingBox(),
      await page.locator("#south").boundingBox(),
    ];
    assert.ok(from && to);
    await page.evaluate(() => {
      document.body.style.userSelect = "none";
    });
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(to.x + 5, to.y + 5, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Control+K");
    await page.keyboard.type("xyz");
    await markThing(page, person, "h1");
    assert.deepEqual(withoutTimes(await sent(stage)).slice(1), [
      'clicked #save, "[Save]", in the frame #design',
      'typed in #note, input "Note", in the frame #design',
      "page error: Error: No parcel …",
      'clicked #filter, "[Filter]"',
      'clicked #remove, "[×]"',
      'clicked #order, "[Order 7 ×]"',
      'clicked #long, button "All orders"',
      "clicked #all",
      'clicked #is-late, input "Late"',
      'dragged #north, "[North]" to #south, "[South]"',
      "pressed ArrowRight",
      "pressed Ctrl+K",
      "pressed character",
    ]);
  });

  test(
    "the person sees the details, and what is left out stays out of later marks",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await stageAt(cleanUp, "/page");
      const { page, person } = stage;
      await page.click("#save");
      await markThing(page, person, "h1");
      await person.write("Broken");
      await person.press("Technical details");
      await person.sees("Clicked Save");
      await person.press("Leave out: Last actions");
      await person.seesNoLonger("Clicked Save");
      await page.keyboard.press("Enter");
      await person.sees("Clicked Save");
      await page.keyboard.press("Enter");
      await person.seesNoLonger("Clicked Save");
      await page.keyboard.press("Escape");
      await person.seesNoLonger("Add");
      await page.keyboard.press("Escape");
      await person.isOff("Point");
      await page.click("#save");
      await person.press("1");
      await person.press("Mark");
      await markThing(page, person, "#save");
      await person.press("Leave out: Browser");
      const { details } = await sent(stage);
      assert.deepEqual([details.breadcrumbs, details.leftOut], [[], ["actions", "browser"]]);
    },
  );

  test(
    "a later mark adds only what is new, and a event that is off is not recorded",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await stageAt(cleanUp, "/page");
      const { page, person, run } = stage;
      await run(["set", "pageErrors", "false"]);
      await run(["set", "failedRequests", "false"]);
      const isBroken = page.waitForEvent("pageerror");
      await page.evaluate(() => {
        setTimeout(() => {
          throw new Error("Broken");
        });
        setTimeout(() => {
          const end = performance.now() + 4000;
          while (performance.now() < end) {
            performance.now();
          }
        });
      });
      await isBroken;
      await run(["set", "pageErrors", "true"]);
      await page.click("#save");
      await markThing(page, person, "h1");
      await markThing(page, person, "#save");
      const told = await sent(stage);
      assert.deepEqual(withoutTimes(told), ["opened http://site/page", 'clicked #save, "[Save]"']);
      assert.deepEqual(told.details.leftOut, ["failedRequests"]);
    },
  );

  test(
    "a mark that is changed keeps its details, and Undo brings none back that was left out",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await stageAt(cleanUp, "/page");
      const { page, person } = stage;
      await page.click("#save");
      await pressTool(person, "Ellipse");
      await person.mayMark();
      await byMouse(
        page,
        [
          { x: 300, y: 300 },
          { x: 420, y: 380 },
        ],
        nowhere,
      );
      await person.sees("Add");
      await person.write("Broken");
      await person.goToKey("Resize the mark");
      await page.keyboard.press("ArrowRight");
      await person.press("Technical details");
      await person.sees("Clicked Save");
      await person.press("Leave out: Last actions");
      await person.seesNoLonger("Clicked Save");
      await person.press("Undo");
      await person.goToKey("Comment");
      const { details } = await sent(stage);
      assert.deepEqual([details.breadcrumbs, details.leftOut], [[], ["actions"]]);
      assert.ok(details.browser);
    },
  );
});

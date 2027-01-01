import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { setTimeout } from "node:timers/promises";

import type { Box } from "../core/shapes.ts";
import {
  about,
  inBrowser,
  isApart,
  measured,
  namesOf,
  type Stage,
  seen,
  stageAt,
} from "./fixtures/callouts.ts";
import { passTime } from "./fixtures/pass-time.ts";
import { personAt } from "./fixtures/person.ts";
import { lastValue, valueAtLast } from "./fixtures/value-at-last.ts";

const secondsToPlaceAnew = 1;

async function coveredByCards(
  { page, person }: Pick<Stage, "page" | "person">,
  selector: string,
): Promise<string[]> {
  const { panel } = await seen(person);
  return page.evaluate(
    ({ wanted, under }) =>
      [...document.querySelectorAll(wanted)]
        .filter((key) => {
          const box = key.getBoundingClientRect();
          const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
          const isUnderPanel = x >= under.x && y >= under.y;
          const top = document.elementFromPoint(x, y);
          return !isUnderPanel && top?.matches("[data-screen-feedback]");
        })
        .map(({ textContent }) => textContent),
    { wanted: selector, under: panel },
  );
}

suite("callouts", { concurrency: 4 }, () => {
  test("the key for the marks hides callouts too, and new ones show again", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/bays");
    await showCallouts(about("#row-1"));
    await person.sees("About #row-1");
    await person.press("Show marks");
    await person.seesNoLonger("About #row-1");
    await page.reload();
    const again = await personAt(page);
    await again.isOff("Show marks");
    const shownNow = (): Promise<boolean | undefined> =>
      again.look((root) =>
        root.querySelector(".callout")?.checkVisibility({ visibilityProperty: true }),
      );
    assert.equal(await valueAtLast(shownNow, false), false);
    await showCallouts(about("#row-3"));
    await again.sees("About #row-3");
    await again.press("Show marks");
    await again.press("Show marks");
    await again.sees("About #row-3");
  });

  test(
    "cards stand in the order of their things, follow them, and what is away is counted",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts } = await stageAt(cleanUp, "/bays");
      await person.press("Fold");
      const rows = [9, 3, 30, 1, 6];
      const answer = await showCallouts(...rows.map((row) => about(`#row-${row}`)));
      assert.equal(answer.notFound, undefined);
      const wanted = async () => {
        const { cards, count } = await seen(person);
        return [namesOf(cards), count];
      };
      assert.deepEqual(await valueAtLast(wanted, ["ABDE", "Callouts out of view: 1"]), [
        "ABDE",
        "Callouts out of view: 1",
      ]);
      const { cards, panel } = await seen(person);
      const letterOf = (row: number): string => "ABCDE".charAt(rows.indexOf(row));
      const middle = page.viewportSize()?.width ?? 0;
      for (const isRight of [true, false]) {
        const onSide = cards
          .filter(({ x }) => x > middle / 3 === isRight)
          .toSorted((a, b) => a.y - b.y);
        const inOrder = [1, 3, 6, 9].map(letterOf).filter((name) => namesOf(onSide).includes(name));
        assert.deepEqual(
          onSide.map(({ name }) => name),
          inOrder,
        );
      }
      assert.ok(cards.every((card) => isApart(card, panel)));
      const first = cards.find(({ name }) => name === letterOf(9));
      await page.locator("#list").evaluate((list) => list.scrollBy(0, 40));
      const isMoved = async () => {
        const now = (await seen(person)).cards.find(({ name }) => name === letterOf(9));
        return now !== undefined && now.y < (first?.y ?? 0);
      };
      assert.ok(await valueAtLast(isMoved, true), "the card goes with its row");
      await page.locator("#list").evaluate((list) => list.scrollTo(0, 10_000));
      assert.deepEqual(await valueAtLast(wanted, ["C", "Callouts out of view: 4"]), [
        "C",
        "Callouts out of view: 4",
      ]);
      await person.press("Callouts out of view: 4");
      await person.sees("About #row-9");
      assert.ok(
        await page.locator("#row-9").evaluate((row) => row.getBoundingClientRect().top > 0),
      );
    },
  );

  test(
    "the answer names kinds and what is not found, in a frame too, and nothing is stored of a list with a mistake",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, showCallouts, run } = await stageAt(cleanUp, "/prototype");
      const inFrame = { ...about("#save", "Too small"), frame: "#design" };
      const { notFound, callouts } = await showCallouts(inFrame, about("#nowhere"), about("h1:("), {
        quote: "Two designs",
        text: "Which one?",
      });
      assert.deepEqual(notFound, [
        { callout: "B", kind: "recommendation", selector: "#nowhere" },
        { callout: "C", kind: "recommendation", selector: "h1:(" },
      ]);
      assert.deepEqual(callouts[3], { callout: "D", kind: "note", quote: "Two designs" });
      await person.sees("Too small\n\nChange it");
      await person.sees("Note\n\nWhich one?");
      const mistaken = JSON.stringify([{ selector: "h1", text: "Long", evidence: [measured] }]);
      const refused = await run(["callouts", "-"], { input: mistaken });
      assert.equal(refused.exitCode, 2);
      assert.match(refused.answer.refused, /Callout A has evidence, but no "verdict"/);
      const noFrame = JSON.stringify([{ selector: "h1", text: "Which one?", frame: "#none" }]);
      assert.match(
        (await run(["callouts", "-"], { input: noFrame })).answer.refused,
        /no frame "#none"/,
      );
      await person.sees("Too small");
    },
  );

  test("lines stay, and each part of the evidence opens under its label", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    const links = ["one", "two"].map((name) => ({ name, url: `https://${name}.example/` }));
    await showCallouts({
      selector: "#save",
      text: "Too small.\nA finger needs more.",
      recommendation: {
        verdict: "Make it 44 px high.",
        evidence: [measured, { label: "Sources", text: "Both say 44 px.", links }],
      },
    });
    await person.sees("Too small.\nA finger needs more.\n\nMake it 44 px high.\n\nSources: 2");
    await person.seesNoLonger("24 px high");
    const pressLabel = async (label: string): Promise<void> => {
      const at = await person.look(
        `(root) => {
          const one = [...root.querySelectorAll("summary")].find((it) => it.textContent === ${JSON.stringify(label)});
          const { x, y } = one.getBoundingClientRect();
          return { x: x + 5, y: y + 5 };
        }` as unknown as (root: ShadowRoot) => { x: number; y: number },
      );
      await page.mouse.click(at.x, at.y);
    };
    await pressLabel("Sources");
    await person.sees("Both say 44 px.");
    await person.seesNoLonger("24 px high");
    const found = await person.look((root) =>
      [...root.querySelectorAll(".evidence a")].map((one) => one.getAttribute("href")),
    );
    assert.deepEqual(found, ["https://one.example/", "https://two.example/"]);
    await pressLabel("Sources");
    await person.seesNoLonger("Both say 44 px.");
    const bare = { verdict: "Move it.", evidence: [] };
    await showCallouts({ selector: "#save", text: "Too low", recommendation: bare });
    await person.sees("Too low\n\nMove it.\n\nNo evidence given");
  });

  test(
    "a comment on a callout still says what it claimed when others have taken its place",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts, ask } = await stageAt(cleanUp, "/next");
      await showCallouts(about("#save", "Too small"));
      await person.press("Comment on callout A");
      await person.write("Why?");
      await page.keyboard.press("Enter");
      await person.sees("Not sent");
      assert.deepEqual(await person.numbers(), ["1"], "its number stands at the thing");
      await person.press("Send all");
      await person.sees("Sent");
      const commentNow = async () => (await ask({ word: "comments" })).comments[0];
      const before = await commentNow();
      const said = '#save, "[Save]" and your callout "Too small\nChange it"';
      assert.equal(before.about, said);
      assert.equal(before.place, undefined);
      await person.press("Make callout A small");
      await person.press("Callout A");
      await showCallouts(about("h1", "Too large"));
      await person.sees("Too large");
      assert.equal((await commentNow()).about, said);
      assert.deepEqual(await person.numbers(), ["1"]);
    },
  );

  test(
    "a rectangle over a callout says which one, and an arrow that only passes over it does not",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts, ask } = await stageAt(cleanUp, "/next");
      await showCallouts(about("h1", "Too large"), about("#save", "Too small"));
      await person.sees("Too large");
      const { cards } = await seen(person);
      const card = cards.find(({ name }) => name === "A");
      assert.ok(card);
      const drag = async (tool: string, from: number, to: number, y: number): Promise<void> => {
        await person.press(tool);
        await person.mayMark();
        await page.mouse.move(from, card.y + 2);
        await page.mouse.down();
        await page.mouse.move(to, y, { steps: 5 });
        await page.mouse.up();
        await person.write("Why?");
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Send now");
      };
      const [left, right] = [card.x - 6, card.x + card.width + 6];
      await drag("Point", left, right, card.y + card.height - 2);
      await drag("Arrow", left, right, card.y + card.height - 2);
      await person.seesNoLonger("Not sent");
      const { comments } = await ask({ word: "comments" });
      const [over, across] = comments.map((one: { about: string }) => one.about);
      assert.match(over, /^a rectangle in .* over your callout "Too large\nChange it"$/s);
      assert.match(across, /^an arrow/);
      assert.doesNotMatch(across, /callout/);
    },
  );

  test(
    "a comment can be about a part of the tool, and the list leads to it",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageAt(cleanUp, "/next");
      await person.press("Settings");
      await person.press("About this tool");
      await person.mayMark();
      const arrow = await person.look((root) => {
        const key = [...root.querySelectorAll("button")].find(
          (one) => one.textContent.trim() === "Arrow",
        );
        const { x, y, width, height } = key?.getBoundingClientRect() ?? new DOMRect();
        return { x: x + width / 2, y: y + height / 2 };
      });
      await page.mouse.click(arrow.x, arrow.y);
      await person.sees("This tool: Arrow");
      await person.write("What is this?");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      const { comments } = await ask({ word: "comments" });
      assert.equal(comments[0].about, 'the feedback tool, button "Arrow"');
      assert.deepEqual(await person.numbers(), ["1"]);
      await person.press("Arrow");
      await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
    },
  );

  test("the next page shows its callouts and the answers in the same tab", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask, showCallouts, site } = await stageAt(cleanUp, "/page");
    await person.press("Whole page");
    await person.write("Larger");
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    const { batches } = await ask({ word: "listen" });
    await ask({ word: "ack", batch: batches[0].id });
    await showCallouts(about("h1", "About the first page"));
    const early = await ask({
      word: "callouts",
      page: `${site}/next`,
      callouts: [about("h1", "Set before")],
    });
    assert.match(early.note, /not open now/);
    await ask({ word: "open", url: `${site}/next` });
    await person.sees("Set before");
    await person.seesNoLonger("About the first page");
    await showCallouts(about("h1", "About the next page"));
    await ask({ word: "reply", replies: [{ comment: "c1", status: "done", text: "It is" }] });
    await person.sees("About the next page");
    await person.press("Done");
    await person.sees("It is");
    assert.equal(page.context().pages().length, 1);
    assert.equal(page.url(), `${site}/next`);
  });

  test(
    "no callout lies under the panel, and in a narrow window each can be read",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts } = await stageAt(cleanUp, "/page", {
        width: 360,
        height: 740,
      });
      await showCallouts(about("h1"), about("li:first-child button"), about("#save"));
      const badges = async () => namesOf((await seen(person)).badges);
      assert.equal(await valueAtLast(badges, "ABC"), "ABC");
      const check = async (): Promise<void> => {
        const { cards, badges: small, panel } = await seen(person);
        for (const box of [...cards, ...small]) {
          assert.ok(
            isApart(box, panel),
            `${JSON.stringify(box)} is under ${JSON.stringify(panel)}`,
          );
          assert.ok(
            box.x >= 0 && box.x + box.width <= (page.viewportSize()?.width ?? 0) && box.y >= 0,
          );
        }
      };
      await check();
      await person.press("Callout C");
      await person.sees("About #save");
      await check();
      for (const key of ["Unfold", "Fold", "Unfold"]) {
        await person.press(key);
        await valueAtLast(async () => {
          const { cards, panel } = await seen(person);
          return cards.every((card) => isApart(card, panel));
        }, true);
        await check();
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      await valueAtLast(async () => namesOf((await seen(person)).cards), "ABC");
      await check();
      await page.evaluate(() => {
        const near = document.createElement("button");
        near.textContent = "Near the panel";
        near.id = "near";
        near.style.cssText = "position: fixed; left: 760px; top: 640px";
        document.body.append(near);
      });
      await showCallouts(about("#near"));
      await person.sees("About #near");
      assert.equal(namesOf((await seen(person)).cards), "A");
      await check();
    },
  );

  test(
    "the whole tool can be used under a modal dialog, and with a popover over the page",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts, ask } = await stageAt(cleanUp, "/dialog");
      await page.click("#ask");
      await page.waitForFunction(() => document.querySelector("dialog > [data-screen-feedback]"));
      await showCallouts(about("#yes", "Yes to what?"));
      await person.press("Comment on callout A");
      await person.write("To all");
      await page.keyboard.press("Enter");
      await person.press("Settings");
      await person.sees("Shortcut");
      await person.press("Settings");
      await page.locator("dialog").evaluate(async (dialog) => {
        const hint = document.createElement("div");
        hint.popover = "auto";
        hint.style.cssText = "inset: 0; width: 100vw; height: 100vh; background: gold";
        dialog.append(hint);
        const isOpen = new Promise((hear) => hint.addEventListener("toggle", hear, { once: true }));
        hint.showPopover();
        await isOpen;
      });
      await person.press("Fold");
      await person.press("Unfold");
      await person.press("Send all");
      await person.sees("Sent");
      assert.equal((await ask({ word: "comments" })).comments[0].text, "To all");
    },
  );

  test("no card lies on what can be read or used, whatever it is", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Fold");
    const near: Box = { x: 620, y: 120, width: 260, height: 190 };
    const at = "position: absolute; left: 620px; top: 120px; width: 260px; height: 190px";
    const key = `<button style="${at}">Delete</button>`;
    const things = {
      nothing: "",
      image: `<img alt="" style="${at}" src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>">`,
      "image with words on its middle": `<img alt="" style="${at}; height: 560px" src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>"><b style="position: absolute; left: 730px; top: 390px">Words</b>`,
      canvas: `<canvas style="${at}"></canvas>`,
      frame: `<iframe style="${at}"></iframe>`,
      slider: `<div role="slider" style="${at}"></div>`,
      field: `<div contenteditable style="${at}"></div>`,
      focusable: `<div tabindex="0" style="${at}"></div>`,
      component: `<div><template shadowrootmode="open">${key}</template></div>`,
      "closed component": `<my-key style="${at}"><template shadowrootmode="closed">${key}</template></my-key>`,
      "words in a main part that a script can focus": `<main tabindex="-1"><p style="${at}">${"Words to read. ".repeat(20)}</p></main>`,
      "a text that goes on below the window": `<p style="${at}; height: auto">${"Words to read. ".repeat(400)}</p>`,
    };
    for (const [name, html] of Object.entries(things)) {
      await page.evaluate((inside) => {
        document.querySelector<HTMLElement>("#save")?.style.setProperty("translate", "460px 90px");
        const holder = document.querySelector("#near") ?? document.createElement("div");
        holder.id = "near";
        holder.setHTMLUnsafe(inside);
        document.body.append(holder);
      }, html);
      await showCallouts(about("#save", `Beside ${name}`));
      await person.sees(`Beside ${name}`);
      const isFree = async () => (await seen(person)).cards.every((card) => isApart(card, near));
      const wanted = name !== "nothing";
      assert.equal(await valueAtLast(isFree, wanted), wanted, name);
    }
  });

  test("the keys of a page stay free however it has scrolled or changed", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Fold");
    const coveredKeys = () => coveredByCards({ page, person }, "button, small");
    const show = (html: string) =>
      page.evaluate((inside) => {
        document.body.innerHTML = inside;
        scrollTo(0, 0);
      }, html);
    const shownNames = async () => {
      const { cards, badges } = await seen(person);
      return namesOf([...cards, ...badges]);
    };
    const rows = Array.from({ length: 60 }, (_, row) => {
      const keys = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
      const ones = keys.map((name) => `<button id="${name}${row}">${name} ${row}</button>`);
      return `<p style="margin: 6px 0; white-space: nowrap">${ones.join(" ")}</p>`;
    }).join("");
    await show(`<style>html, body { height: 100%; margin: 0 }</style>${rows}`);
    await showCallouts(about("#First40"), about("#Second44"));
    await page.evaluate(() => scrollTo(0, 1700));
    assert.equal(await valueAtLast(shownNames, "AB"), "AB");
    assert.deepEqual(await valueAtLast(coveredKeys, []), []);

    const small =
      '<small style="display: block; width: 60px; margin-left: 640px; font: 10px/12px sans-serif">Small print</small>';
    const next = '<button id="save" style="display: block; margin-left: 460px">Save</button>';
    const long = '<div style="height: 1900px"></div>';
    await show(
      `<style>html, body { height: 100%; margin: 0 }</style>${long}${next}${small}${long}`,
    );
    await showCallouts(about("#save", "Beside small print"));
    await page.evaluate(() => {
      const { top } = document.querySelector("small")?.getBoundingClientRect() ?? new DOMRect();
      scrollTo(0, Math.round(top) - (12 * 24 + 13));
    });
    await valueAtLast(shownNames, "A");
    assert.deepEqual(await valueAtLast(coveredKeys, []), []);

    const bar = "position: fixed; left: 620px; top: 120px; width: 260px; height: 190px";
    const save = '<button id="save" style="margin-left: 460px">Save</button>';
    const space = '<div style="height: 1000px"></div>';
    await show(`<style>html, body { height: auto; margin: 40px }</style>
      <section style="height: 300px">Top <nav style="${bar}"><button style="width: 100%; height: 100%">Fixed</button></nav></section>
      <div style="height: 600px"></div>${save}${space}${space}`);
    await showCallouts(about("#save", "Beside a bar"));
    await page.evaluate(() => scrollTo(0, 760));
    await person.sees("Beside a bar");
    assert.deepEqual(await valueAtLast(coveredKeys, []), []);

    await show(`${save}${space}`);
    await showCallouts(about("#save", "Before a menu opens"));
    await person.sees("Before a menu opens");
    const [card] = (await seen(person)).cards;
    assert.ok(card);
    await setTimeout(500);
    await page.evaluate(({ x, y }) => {
      const entry = document.createElement("button");
      entry.textContent = "Entry";
      entry.style.cssText = `position: absolute; left: ${x + 40}px; top: ${y + 10}px`;
      document.body.append(entry);
    }, card);
    assert.deepEqual(await valueAtLast(coveredKeys, []), []);
    await person.sees("Before a menu opens");
  });

  test(
    "a callout stays with its thing when the page is drawn anew, and says when that is not sure",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts, ask, site } = await stageAt(cleanUp, "/list");
      const entryPointedAt = async () => {
        const height = await person.look((root) => {
          const drawn = root.querySelector(".callout-line path")?.getAttribute("d") ?? "";
          return Number(/[\d.]+$/.exec(drawn)?.[0]);
        });
        return page.evaluate((y) => {
          const entries = [...document.querySelectorAll(".entry")];
          const entry = entries.find((one) => {
            const { top, bottom } = one.getBoundingClientRect();
            return y >= top && y <= bottom;
          });
          return entry?.firstChild?.textContent?.trim();
        }, height);
      };
      const drawAnew = (names: string) =>
        page.evaluate((given) => {
          sessionStorage.setItem("names", given);
          dispatchEvent(new Event("names"));
        }, names);
      await showCallouts(about(".entry:nth-child(2) button", "This one is wrong"));
      assert.equal(await valueAtLast(entryPointedAt, "Beta"), "Beta");
      await drawAnew("New,Alpha,Beta,Gamma");
      await page.waitForFunction(() => document.querySelectorAll(".entry").length === 4);
      assert.equal(await valueAtLast(entryPointedAt, "Beta"), "Beta", "drawn anew");
      await drawAnew("Newer,New,Alpha,Beta,Gamma");
      await page.reload();
      assert.equal(await valueAtLast(entryPointedAt, "Beta"), "Beta", "loaded again");

      await drawAnew("Alpha,Gamma");
      await person.press("Callouts without a place: 1");
      await person.sees("Its place is gone");
      await person.sees("This one is wrong");

      await drawAnew(Array.from({ length: 40 }, () => "Same").join());
      await showCallouts(about(".entry:nth-child(2) button", "One of many"));
      await person.sees("One of many");
      await page.reload();
      await person.press("Callouts without a place: 1");
      await person.sees("Its place is not sure");
      await person.sees("One of many");

      const position = about(".entry:nth-child(2) button", "Set before");
      await ask({ word: "open", url: `${site}/next` });
      await ask({ word: "callouts", page: `${site}/list`, callouts: [position] });
      await ask({ word: "open", url: `${site}/list` });
      await person.press("Callouts without a place: 1");
      await person.sees("Its place is not sure");
      await person.sees("Set before");
    },
  );

  test("what was not found or not clear does not become a target later", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    const show = (names: readonly string[]) =>
      page.evaluate((all) => {
        document.body.innerHTML = all.map((one) => `<li>${one} <b>Delete</b></li>`).join("");
      }, names);
    await show(["Alpha", "Beta"]);
    const { notFound } = await showCallouts(
      { quote: "Delete", text: "Which one?" },
      about("b", "Two of them"),
      { selector: "li:first-child b", quote: "Remove", text: "Other words" },
    );
    assert.equal(notFound.length, 3);
    await show(["Beta"]);
    const drawn = () =>
      person.look((root) => root.querySelectorAll('.callout-line path[d]:not([d=""])').length);
    await passTime(page, secondsToPlaceAnew);
    assert.equal(await drawn(), 0);
    assert.equal((await seen(person)).count, "Callouts without a place: 3");
    await person.press("Callouts without a place: 3");
    await person.sees("Its place is gone");
  });

  test("a card leaves what comes to lie under it by any movement", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Fold");
    const isCovered = async () =>
      (await coveredByCards({ page, person }, "#list button, #entry")).length > 0;
    const entries = Array.from({ length: 12 }, (_, at) => `<p><button>Entry ${at}</button></p>`);
    const list = `<div id="list" style="position: absolute; left: 600px; top: 40px; width: 400px; height: 400px; overflow: auto"><div style="height: 500px"></div>${entries.join("")}</div>`;
    const save =
      '<button id="save" style="position: absolute; left: 460px; top: 200px">Save</button>';
    await page.evaluate((html) => {
      document.body.innerHTML = html;
    }, save + list);
    await showCallouts(about("#save", "Beside a list"));
    await person.sees("Beside a list");
    await setTimeout(500);
    assert.equal((await seen(person)).cards.length, 1);
    const isUnderCard = await page.locator("#list").evaluate((list) => {
      list.scrollTo(0, 450);
      return [...list.querySelectorAll("button")].some((entry) => {
        const { x, y, width, height } = entry.getBoundingClientRect();
        const top = document.elementFromPoint(x + width / 2, y + height / 2);
        return top?.matches("[data-screen-feedback]");
      });
    });
    assert.ok(isUnderCard, "an entry comes to lie under the card");
    assert.equal(await valueAtLast(isCovered, false), false, "a list without a target scrolls");

    await page.evaluate((html) => {
      document.body.innerHTML = `${html}<button id="moves" style="position: absolute; left: 100px; top: 600px">Moves</button>`;
      const moves = document.querySelector<HTMLElement>("#moves");
      const move = (now: number): void => {
        moves?.style.setProperty("left", `${100 + (now % 50)}px`);
        requestAnimationFrame(move);
      };
      move(0);
    }, save);
    await showCallouts(about("#save", "Before a menu"), about("#moves", "Never rests"));
    await person.sees("Before a menu");
    await setTimeout(500);
    const card = (await seen(person)).cards.find(({ name }) => name === "A");
    assert.ok(card);
    const isUnderA = await page.evaluate(({ x, y }) => {
      const entry = document.createElement("button");
      entry.id = "entry";
      entry.textContent = "Entry";
      entry.style.cssText = `position: absolute; left: ${x + 40}px; top: ${y + 10}px`;
      document.body.append(entry);
      const { width, height } = entry.getBoundingClientRect();
      const top = document.elementFromPoint(x + 40 + width / 2, y + 10 + height / 2);
      return top?.matches("[data-screen-feedback]");
    }, card);
    assert.ok(isUnderA, "the entry lies under the card");
    assert.equal(await valueAtLast(isCovered, false), false, "while a target moves");
  });

  test(
    "a card that is opened takes free space, and the count leaves badges free",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
      await person.press("Fold");
      const at = "position: absolute; left: 640px; top: 100px; width: 600px; height: 300px";
      const low = "position: absolute; left: 200px; top: 300px; width: 330px; height: 300px";
      const more = "Words to read. ".repeat(100);
      const save =
        '<button id="save" style="position: absolute; left: 540px; top: 200px">Save</button>';
      await page.evaluate((html) => {
        document.body.innerHTML = html;
      }, `${save}<p style="${at}">${more}</p><p style="${low}">${more}</p>`);
      const words: readonly Box[] = [
        { x: 640, y: 100, width: 600, height: 300 },
        { x: 200, y: 300, width: 330, height: 300 },
      ];
      const evidence = [{ ...measured, text: "24 px high. ".repeat(12) }];
      await showCallouts({ ...about("#save"), recommendation: { verdict: "Change it", evidence } });
      await person.sees("About #save");
      const isFree = async () => {
        const { cards } = await seen(person);
        return (
          cards.length === 1 && cards.every((card) => words.every((one) => isApart(card, one)))
        );
      };
      await person.press("Make callout A small");
      await person.press("Callout A");
      assert.equal(await valueAtLast(isFree, true), true, "from its badge");
      await person.look((root) => root.querySelector<HTMLElement>("summary")?.click());
      await person.sees("24 px high");
      assert.equal(await valueAtLast(isFree, true), true, "with its evidence");

      await page.evaluate(() => {
        const wall = "position: absolute; top: 0; height: 640px; width: 1200px; left: 0";
        const low =
          "position: absolute; left: 20px; bottom: 20px; width: 40px; height: 24px; padding: 0";
        const far = '<button id="far" style="position: absolute; top: 3000px">Far</button>';
        document.body.innerHTML = `<canvas style="${wall}"></canvas><button id="low" style="${low}">Low</button>${far}`;
      });
      await showCallouts(about("#low"), about("#far"));
      await person.press("Make callout A small");
      const isBadgeFree = () =>
        person.look((root) => {
          const badge = [...root.querySelectorAll<HTMLElement>(".callout-badge")].find(
            (one) => !one.hidden,
          );
          const { x, y, width, height } = badge?.getBoundingClientRect() ?? new DOMRect();
          const count =
            root.querySelector(".callouts-more")?.getBoundingClientRect() ?? new DOMRect();
          const isOver =
            x < count.right && x + width > count.x && y < count.bottom && y + height > count.y;
          return badge !== undefined && count.width > 0 && !isOver;
        });
      assert.equal(await valueAtLast(isBadgeFree, true), true);
    },
  );

  test(
    "a screen reader hears each new set once, and the focus outlives the last one",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
      await person.press("Fold");
      await person.look((root) => {
        const news = root.querySelector<HTMLElement>('p.unseen[role="status"]');
        new MutationObserver(() => {
          const said = news?.textContent ? 1 : 0;
          news?.setAttribute("data-told", String(Number(news.dataset.told ?? 0) + said));
        }).observe(news as Node, { childList: true, characterData: true, subtree: true });
      });
      const told = () =>
        person.look((root) =>
          Number(root.querySelector<HTMLElement>("[data-told]")?.dataset.told ?? 0),
        );
      await showCallouts(about("#save", "The first"));
      assert.equal(await valueAtLast(told, 1), 1);
      await showCallouts(about("h1", "The second"));
      assert.equal(await valueAtLast(told, 2), 2, "as many as before, but others");
      for (const path of ["/other", "/next"]) {
        await page.evaluate((next) => history.pushState({}, "", next), path);
        await (path === "/next" ? person.sees("The second") : person.seesNoLonger("The second"));
      }
      await passTime(page, secondsToPlaceAnew);
      assert.equal(await told(), 2, "these are not new");

      await person.press("Make callout A small");
      await page.keyboard.press("Enter");
      await person.sees("The second");
      await showCallouts();
      await person.seesNoLonger("The second");
      const isFocusInTool = () => person.look((root) => root.activeElement !== null);
      assert.equal(await valueAtLast(isFocusInTool, true), true);
    },
  );

  test("a badge leaves the words of its thing in view in any window", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Fold");
    const keys = ["Sort", "Print", "A"].map((name) => `<button id="${name}">${name}</button>`);
    await page.evaluate(
      (html) => {
        document.body.innerHTML = html;
      },
      `<style>body { margin: 16px; font: 16px sans-serif } p { margin: 0 0 8px }
      div { display: flex; gap: 8px } button { font: inherit; padding: 2px 10px }
      .small button { font-size: 10px; padding: 0 2px }</style>
      <p id="text">Ten parcels are on the belt today, and two of them are late.</p>
      <div>${keys.join("")}</div><p id="below">The list of all of them in the order in which they came.</p>`,
    );
    await showCallouts(...["#Sort", "#Print", "#A", "#text"].map((selector) => about(selector)));
    const wordsOfThings = () =>
      page.evaluate(() =>
        ["#Sort", "#Print", "#A", "#text", "#below"].map((selector) => {
          const words = new Range();
          words.selectNodeContents(document.querySelector(selector) as Element);
          const { x, y, width, height } = words.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
    for (const size of ["", "small"]) {
      await page.evaluate((name) => {
        document.body.className = name;
      }, size);
      for (const width of [360, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 740 });
        const hidden = async () => {
          const [words, { badges }] = [await wordsOfThings(), await seen(person)];
          const inView = size === "" ? words : words.slice(0, -1);
          return badges.filter((badge) => inView.some((one) => !isApart(badge, one)));
        };
        assert.deepEqual(await valueAtLast(hidden, []), [], `${size} ${width}`);
        const count = async () => (await seen(person)).count;
        assert.equal(await valueAtLast(count, ""), "", `${size} ${width}`);
      }
    }
  });

  test("an opened card makes room for a number that grows", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next", {
      width: 360,
      height: 740,
    });
    await page.evaluate(() => {
      document.body.innerHTML = `<style>body { margin: 0 } canvas { display: block; width: 100%; height: 600px }</style>
        <b id="score">Score 0</b><canvas></canvas>`;
    });
    await showCallouts(about("#score"));
    await person.press("Callout A");
    await person.sees("About #score");
    const isInView = async () => {
      const score = await page.locator("#score").boundingBox();
      const { cards, badges } = await seen(person);
      return score !== null && [...cards, ...badges].every((one) => isApart(one, score));
    };
    assert.equal(await valueAtLast(isInView, true), true);
    await page.locator("#score").evaluate((score) => score.replaceChildren("Score 1,000,000"));
    await setTimeout(300);
    assert.equal(await valueAtLast(isInView, true), true, "after it has grown");
  });

  test("each callout can be reached and read, also one without a place", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Fold");
    await page.evaluate(() => {
      const space = '<div style="height: 1800px"></div>';
      document.body.innerHTML = ["one", "two", "three", "four"]
        .map((name) => `<button id="${name}">${name}</button>${space}`)
        .join("");
    });
    const { notFound } = await showCallouts(
      ...["#one", "#two", "#three", "#four", "#nowhere"].map((selector) => about(selector)),
    );
    assert.deepEqual(notFound, [{ callout: "E", kind: "recommendation", selector: "#nowhere" }]);
    const cardNow = async () => namesOf((await seen(person)).cards);
    assert.equal(await valueAtLast(cardNow, "A"), "A");
    let order = "";
    for (const name of "BCDEABCDE") {
      await person.press("Callouts out of view");
      order += (await lastValue(async () => (await cardNow()).includes(name), true)) ? name : "-";
    }
    assert.equal(order, "BCDEABCDE");
    await person.sees("Its place is gone");
    await person.sees("About #nowhere");
    await showCallouts(about("#nowhere", "The only one"));
    await person.press("Callouts without a place: 1");
    await person.sees("The only one");
    assert.equal((await seen(person)).count, "", "what is read now is not counted");
    await person.press("Make callout A small");
    await person.seesNoLonger("The only one");
    await person.sees("Callouts without a place: 1");
  });

  test("the number of callouts is whole, or not there without room for it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next", {
      width: 390,
      height: 740,
    });
    await showCallouts(about("#nowhere"));
    await person.sees("Callouts without a place: 1");
    await person.press("Unfold");
    await page.setViewportSize({ width: 390, height: 200 });
    await page.waitForTimeout(2 * secondsToPlaceAnew * 1000);
    const cut = await person.look((root) =>
      [...root.querySelectorAll("button")]
        .filter((key) => key.textContent.startsWith("Callouts") && key.checkVisibility())
        .map((key) => key.getBoundingClientRect().y)
        .filter((y) => y < 0),
    );
    assert.deepEqual(cut, []);
  });

  test("a long card ends above the panel, also in a smaller window", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next", {
      width: 360,
      height: 740,
    });
    await person.press("Unfold");
    await showCallouts(about("#save", "A long sentence that says what is wrong here. ".repeat(40)));
    await person.press("Callout A");
    const isWhole = async () => {
      const { cards, panel } = await seen(person);
      const height = page.viewportSize()?.height ?? 0;
      return (
        cards.length === 1 &&
        cards.every((card) => {
          const isInWindow = card.y >= 0 && card.y + card.height <= height;
          return isInWindow && isApart(card, panel);
        })
      );
    };
    assert.ok(await valueAtLast(isWhole, true), "at first");
    await person.press("Fold");
    assert.ok(await valueAtLast(isWhole, true), "when the panel is small");
    await page.setViewportSize({ width: 360, height: 440 });
    assert.ok(await valueAtLast(isWhole, true), "when the window is smaller");
  });

  test(
    "the focus stays in the tool when a card goes, and Escape folds one",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts } = await stageAt(cleanUp, "/long");
      await person.press("Fold");
      const focused = () =>
        person.look((root) => {
          const { activeElement: one } = root;
          return one?.ariaLabel ?? one?.textContent ?? "the page";
        });
      await showCallouts(about("#save"));
      await person.sees("About #save");
      await person.press("Make callout A small");
      await page.keyboard.press("Enter");
      assert.equal(await valueAtLast(focused, "Comment on callout A"), "Comment on callout A");
      await page.keyboard.press("Escape");
      await person.seesNoLonger("About #save");
      assert.match(await focused(), /^Callout A: About #save/);
      await page.keyboard.press("Enter");
      await person.sees("About #save");
      await showCallouts(about("#save", "Another"));
      await person.sees("Another");
      assert.equal(await valueAtLast(focused, "Comment on callout A"), "Comment on callout A");
      await page.evaluate(() => scrollTo(0, 2000));
      await person.seesNoLonger("Another");
      assert.equal(
        await valueAtLast(focused, "Callouts out of view: 1"),
        "Callouts out of view: 1",
      );
    },
  );

  test(
    "Escape makes the card small that was opened last, then the next one",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
      await person.press("Fold");
      await showCallouts(about("h1"), about("#save"), about("#nowhere"));
      const cardsNow = async () => namesOf((await seen(person)).cards);
      assert.equal(await valueAtLast(cardsNow, "AB"), "AB");
      await person.press("Callouts without a place: 1");
      assert.equal(await valueAtLast(cardsNow, "ABC"), "ABC");
      await page.keyboard.press("Escape");
      assert.equal(await valueAtLast(cardsNow, "AB"), "AB", "the one opened last");
      await page.locator("#save").evaluate((save) => {
        const third = document.createElement("button");
        third.id = "third";
        third.textContent = "Third";
        third.style.cssText = "display: block; margin-top: 200px";
        save.after(third);
      });
      await showCallouts(about("h1"), about("#save"), about("#third"));
      assert.equal(await valueAtLast(cardsNow, "ABC"), "ABC");
      for (const name of "ABC") {
        await person.press(`Make callout ${name} small`);
      }
      for (const name of "CAB") {
        await person.press(`Callout ${name}`);
        const isOpen = async () => (await cardsNow()).includes(name);
        assert.ok(await valueAtLast(isOpen, true), name);
      }
      for (const left of ["AC", "C", ""]) {
        await page.keyboard.press("Escape");
        assert.equal(await valueAtLast(cardsNow, left), left);
      }
    },
  );

  test("a card without a place stays where it was opened", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await showCallouts(about("#save"), about("#nowhere"));
    await person.press("Callouts without a place: 1");
    await person.sees("About #nowhere");
    const cardNow = async () => (await seen(person)).cards.find(({ name }) => name === "B");
    const before = await cardNow();
    await page.locator("#save").evaluate((save) => save.remove());
    await person.sees("Callouts without a place: 1");
    await page.evaluate(() => document.body.append("More words"));
    await passTime(page, secondsToPlaceAnew);
    assert.deepEqual(await cardNow(), before);
  });

  test("a badge stays where it is when its card opens", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Fold");
    await page.evaluate(() => {
      const words = "Kilograms and parcels in each bay of the hall ".repeat(3);
      const row = `<tr>${`<td>${words}</td>`.repeat(4)}</tr>`;
      document.body.innerHTML = `<table><tr><td></td><td><b id="save">Weight</b></td></tr>${row.repeat(12)}</table>`;
    });
    await showCallouts(about("#save"));
    await person.press("Callout A");
    await person.sees("About #save");
    await person.press("Make callout A small");
    await person.seesNoLonger("About #save");
    const badgeNow = async () => (await seen(person)).badges[0];
    const before = await badgeNow();
    await person.press("Callout A");
    await person.sees("About #save");
    await passTime(page, secondsToPlaceAnew);
    assert.deepEqual(await badgeNow(), before);
  });

  test("a note can name a page to read, which does not look like evidence", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, run } = await stageAt(cleanUp, "/next");
    const links = [{ name: "Our guide", url: "https://guide.example/keys" }];
    const note = { selector: "#save", text: "This follows our guide.", links };
    assert.equal((await run(["callouts", "-"], { input: JSON.stringify([note]) })).exitCode, 0);
    await person.sees("Note\n\nThis follows our guide.\n\nSee also Our guide");
    const drawn = await person.look((root) => ({
      evidence: root.querySelectorAll(".evidence").length,
      url: root.querySelector(".callout a")?.getAttribute("href"),
    }));
    assert.deepEqual(drawn, { evidence: 0, url: "https://guide.example/keys" });
  });
});

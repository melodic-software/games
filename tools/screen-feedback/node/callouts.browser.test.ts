import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import type { NewEvidence } from "../core/callout.ts";
import type { Box } from "../core/contracts.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import type { WrittenCallout } from "./read-callouts.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
const measured: NewEvidence = { label: "Measurement", words: "24 px high", links: [] };
const about = (selector: string, words = `About ${selector}`): WrittenCallout => ({
  selector,
  words,
  recommendation: { verdict: "Change it", evidence: [measured] },
});

interface Seen {
  readonly cards: readonly (Box & { readonly name: string })[];
  readonly badges: readonly (Box & { readonly name: string })[];
  readonly panel: Box;
  readonly count: string;
}
const seen = (person: Person): Promise<Seen> =>
  person.look((root) => {
    const boxOf = (element: Element | null) => {
      const { x, y, width, height } = element?.getBoundingClientRect() ?? new DOMRect();
      return { x, y, width, height };
    };
    const shown = (selector: string) =>
      [...root.querySelectorAll(selector)]
        .filter((one) => one.checkVisibility({ visibilityProperty: true }))
        .map((one) => ({
          name: (one.querySelector(".callout-letter") ?? one).textContent ?? "",
          ...boxOf(one),
        }));
    const more = root.querySelector<HTMLElement>(".callouts-more");
    return {
      cards: shown(".callout"),
      badges: shown(".callout-badge"),
      panel: boxOf(root.querySelector(".desk")),
      count: more?.checkVisibility() ? (more.textContent ?? "") : "",
    };
  });
const namesOf = (all: readonly { readonly name: string }[]): string =>
  all
    .map(({ name }) => name)
    .toSorted()
    .join("");
const isApart = (one: Box, other: Box): boolean =>
  one.x + one.width <= other.x ||
  other.x + other.width <= one.x ||
  one.y + one.height <= other.y ||
  other.y + other.height <= one.y;

interface Stage extends Loop {
  readonly page: Page;
  readonly person: Person;
  explain(...callouts: readonly WrittenCallout[]): Promise<Awaited<ReturnType<Loop["ask"]>>>;
}
async function stageAt(
  cleanUp: AsyncDisposableStack,
  path: string,
  size = { width: 1280, height: 720 },
): Promise<Stage> {
  const loop = await openLoop(cleanUp);
  const page = await loop.open(path);
  await page.setViewportSize(size);
  const explain = (...callouts: readonly WrittenCallout[]) =>
    loop.ask({ word: "explain", callouts });
  return { ...loop, page, person: await personAt(page), explain };
}

suite("callouts", { concurrency: 4 }, () => {
  test(
    "cards stand in the order of their things, follow them, and what is away is counted",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, explain } = await stageAt(cleanUp, "/bays");
      await person.press("Fold");
      const rows = [9, 3, 30, 1, 6];
      const answer = await explain(...rows.map((row) => about(`#row-${row}`)));
      assert.equal(answer.missing, undefined);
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
    "the answer names kinds and what is missing, in a frame too, and a verdict without proof is refused",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, explain, run } = await stageAt(cleanUp, "/prototype");
      const inFrame = { ...about("#save", "Too small"), frame: "#design" };
      const { missing, explained } = await explain(inFrame, about("#nowhere"), about("h1:("), {
        quote: "Two designs",
        words: "Which one?",
      });
      assert.deepEqual(missing, [
        { callout: "B", kind: "recommendation", selector: "#nowhere" },
        { callout: "C", kind: "recommendation", selector: "h1:(" },
      ]);
      assert.deepEqual(explained[3], { callout: "D", kind: "note", quote: "Two designs" });
      await person.sees("Too small\n\nChange it");
      await person.sees("Note\n\nWhich one?");
      const unproven = JSON.stringify([{ selector: "h1", words: "Long", verdict: "Shorten it" }]);
      const refused = await run(["explain", "-"], { input: unproven });
      assert.equal(refused.exitCode, 1);
      assert.match(refused.answer.refused, /Callout A has a verdict without proof/);
      const noFrame = JSON.stringify([{ selector: "h1", words: "Which one?", frame: "#none" }]);
      assert.match(
        (await run(["explain", "-"], { input: noFrame })).answer.refused,
        /no frame "#none"/,
      );
      await person.sees("Too small");
    },
  );

  test("lines stay, and each part of the evidence opens under its label", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, explain } = await stageAt(cleanUp, "/next");
    const links = ["one", "two"].map((name) => ({ name, address: `https://${name}.example/` }));
    await explain({
      selector: "#save",
      words: "Too small.\nA finger needs more.",
      recommendation: {
        verdict: "Make it 44 px high.",
        evidence: [measured, { label: "Sources", words: "Both say 44 px.", links }],
      },
    });
    await person.sees("Too small.\nA finger needs more.\n\nMake it 44 px high.");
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
  });

  test(
    "a comment on a callout still says what it claimed when others have taken its place",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, explain, ask } = await stageAt(cleanUp, "/next");
      await explain(about("#save", "Too small"));
      await person.press("Comment on callout A");
      await person.write("Why?");
      await page.keyboard.press("Enter");
      await person.sees("Not sent");
      assert.deepEqual(await person.numbers(), ["1"], "its number stands on the card");
      await person.press("Send all");
      await person.sees("Sent");
      const commentNow = async () => (await ask({ word: "comments" })).comments[0];
      const before = await commentNow();
      assert.equal(before.about, 'your callout "[Too small\nChange it]"');
      assert.equal(before.place, undefined);
      await person.press("Make callout A small");
      await person.press("Callout A");
      await explain(about("h1", "Too large"));
      await person.sees("Too large");
      await person.sees("Its place is gone");
      assert.equal((await commentNow()).about, 'your callout "[Too small\nChange it]"');
      assert.deepEqual(await person.numbers(), []);
    },
  );

  test(
    "a rectangle over a callout says which one, and an arrow that only passes over it does not",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, explain, ask } = await stageAt(cleanUp, "/next");
      await explain(about("h1", "Too large"), about("#save", "Too small"));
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
    const { page, person, ask, explain, site } = await stageAt(cleanUp, "/page");
    await person.press("Say what you want");
    await person.write("Larger");
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    const { batches } = await ask({ word: "listen" });
    await ask({ word: "ack", batch: batches[0].id });
    await explain(about("h1", "About the first page"));
    const early = await ask({
      word: "explain",
      page: `${site}/next`,
      callouts: [about("h1", "Set before")],
    });
    assert.match(early.note, /not open now/);
    await ask({ word: "open", address: `${site}/next` });
    await person.sees("Set before");
    await person.seesNoLonger("About the first page");
    await explain(about("h1", "About the next page"));
    await ask({ word: "answer", answers: [{ comment: "c1", status: "done", words: "It is" }] });
    await person.sees("About the next page");
    await person.sees("It is");
    assert.equal(page.context().pages().length, 1);
    assert.equal(page.url(), `${site}/next`);
  });

  test(
    "no callout lies under the panel, and in a narrow window each can be read",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, explain } = await stageAt(cleanUp, "/page", {
        width: 360,
        height: 740,
      });
      await explain(about("h1"), about("li:first-child button"), about("#save"));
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
      for (const key of ["Fold", "Unfold"]) {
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
      await explain(about("#near"));
      await person.sees("About #near");
      assert.equal(namesOf((await seen(person)).cards), "A");
      await check();
    },
  );

  test(
    "in a narrow window the editor stays inside at each edge, also while it grows",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const size = { width: 360, height: 640 };
      const { page, person } = await stageAt(cleanUp, "/next", size);
      await person.press("Point");
      await person.mark(100, 60);
      await person.write("One");
      const editor = () =>
        person.look((root) => {
          const { left, top, right, bottom } =
            root.querySelector(".editor")?.getBoundingClientRect() ?? new DOMRect();
          const title = root.querySelector(".editor h2")?.getBoundingClientRect() ?? new DOMRect();
          return { left, top, right, bottom, x: title.x + 10, y: title.y + title.height / 2 };
        });
      const corners = [
        [0, 0],
        [360, 0],
        [360, 640],
        [0, 640],
      ] as const;
      for (const [x, y] of corners) {
        const before = await editor();
        await page.mouse.move(before.x, before.y);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 5 });
        await page.mouse.up();
        const { left, top, right, bottom } = await editor();
        assert.ok(left >= 0 && top >= 0 && right <= size.width && bottom <= size.height);
        const [across, down] = [
          x === 0 ? left : size.width - right,
          y === 0 ? top : size.height - bottom,
        ];
        assert.ok(across <= 10 && down <= 10, `it is at the edge: ${across}, ${down}`);
      }
      for (let line = 0; line < 12; line += 1) {
        await page.keyboard.press("Shift+Enter");
      }
      await person.write("end");
      const { top, bottom } = await editor();
      assert.ok(top >= 0 && bottom <= size.height, `it grew to ${top}, ${bottom}`);
      await person.press("Close");
      await person.seesNoLonger("Send now");
      await person.sees("One");
    },
  );

  test(
    "the whole tool can be used under a modal dialog, and with a popover over the page",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, explain, ask } = await stageAt(cleanUp, "/dialog");
      await page.click("#ask");
      await page.waitForFunction(() => document.querySelector("dialog > [data-screen-feedback]"));
      await explain(about("#yes", "Yes to what?"));
      await person.press("Comment on callout A");
      await person.write("To all");
      await page.keyboard.press("Enter");
      await person.press("Settings");
      await person.sees("Text size");
      await person.press("Settings");
      await page.locator("dialog").evaluate(async (dialog) => {
        const hint = document.createElement("div");
        hint.popover = "auto";
        hint.style.cssText = "inset: 0; width: 100vw; height: 100vh; background: gold";
        dialog.append(hint);
        // Why: the tool comes back above it when it hears of this event, which it does first.
        const isOpen = new Promise((hear) => hint.addEventListener("toggle", hear, { once: true }));
        hint.showPopover();
        await isOpen;
      });
      await person.press("Fold");
      await person.press("Unfold");
      await person.press("Send all");
      await person.sees("Sent");
      assert.equal((await ask({ word: "comments" })).comments[0].words, "To all");
    },
  );
});

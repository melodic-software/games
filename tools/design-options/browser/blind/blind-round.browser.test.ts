import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import {
  boxesOf,
  inBrowser,
  openBeside,
  openRoundPage,
  press,
} from "../../node/fixtures/open-round.ts";
import { blindRound, hiddenWords } from "../../node/fixtures/small-round.ts";
import type { PracticeRound } from "../../node/fixtures/temporary-round.ts";

const preferencesIn = (round: PracticeRound) =>
  round.answer()?.comparisons?.map(({ preference }) => preference);
const optionAt = (round: PracticeRound, question: number, place: number) =>
  round.answer()?.comparisons?.[question]?.options[place];

const allOnPage = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const screens = [...document.querySelectorAll("[data-screen]")];
    const inside = screens.map(({ shadowRoot }) => shadowRoot?.innerHTML ?? "");
    const fields = screens.flatMap(({ shadowRoot }) =>
      [...(shadowRoot?.querySelectorAll("textarea") ?? [])].map(({ value }) => value),
    );
    const kept = [localStorage, sessionStorage].map((storage) => JSON.stringify({ ...storage }));
    const loaded = performance.getEntriesByType("resource").map(({ name }) => name);
    const page = [document.title, document.cookie, document.documentElement.outerHTML];
    return [...page, ...inside, ...fields, ...kept, ...loaded].join("\n");
  });
const leaksIn = (text: string): string[] => hiddenWords.filter((word) => text.includes(word));

test("The page named an option before the end, or did not name it after.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const seen = [await allOnPage(page)];
  await page.getByRole("button", { name: "Begin" }).click();
  await page.getByRole("button", { name: "Prefer B" }).click();
  await page.getByRole("status").getByText("You prefer B.").waitFor();
  await page.getByRole("textbox", { name: "Your words" }).fill("It is calm.");
  seen.push(await allOnPage(page));
  await page.getByRole("button", { name: "Look closer at A" }).click();
  await page.getByRole("heading", { name: "A", exact: true }).waitFor();
  seen.push(await allOnPage(page));
  await page.getByRole("button", { name: "Back to the question" }).click();
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("button", { name: "No difference" }).click();
  await page.getByText("You see no difference.").waitFor();
  seen.push(await allOnPage(page));
  await page.getByRole("button", { name: "Check your choices" }).click();
  await page.getByRole("heading", { name: "Your choices" }).waitFor();
  seen.push(await allOnPage(page));
  assert.deepEqual(seen.flatMap(leaksIn), []);

  await page.getByRole("button", { name: "Finish and see the names" }).click();
  await page.getByRole("heading", { name: "This round is finished" }).waitFor();
  const chosen = optionAt(round, 0, 1);
  const other = optionAt(round, 0, 0);
  await page.getByText(`You preferred ${chosen?.name}.`).waitFor();
  await page.getByText("You saw no difference.").waitFor();
  const cards = await page.locator(".blind-card").allInnerTexts();
  assert.equal(cards.length, 4);
  const abouts = new Map([
    ["Quokka", "Velvet marmalade."],
    ["Walrus", "Crimson origami."],
  ]);
  assert.match(
    cards[0] ?? "",
    new RegExp(`^A\\s+${other?.name}\\s+${abouts.get(other?.name ?? "")}$`),
  );
  assert.match(cards[1] ?? "", new RegExp(`^B\\s+${chosen?.name}\\s+Your choice\\s+`));
  assert.ok(cards[1]?.includes(abouts.get(chosen?.name ?? "") ?? "missing"));

  await round.heard(({ name }) => name === "look.finished");
  const finished = round.events().find(({ name }) => name === "look.finished");
  assert.deepEqual(finished?.data.comparisons, round.answer()?.comparisons);
  assert.deepEqual(preferencesIn(round), [
    { says: "prefers", option: chosen?.id },
    { says: "no-difference" },
  ]);
  assert.equal(round.answer()?.comparisons?.[0]?.words, "It is calm.");
  assert.equal(await page.getByRole("button", { name: /Prefer|No difference/ }).count(), 0);

  await page.getByRole("textbox", { name: "Anything else" }).fill("Said at the end.");
  await round.kept(({ words, isFinished }) => words === "Said at the end." && isFinished);
  await page.reload();
  await page.getByText(`You preferred ${chosen?.name}.`).waitFor();
  const words = page.getByRole("textbox", { name: "Anything else" });
  assert.equal(await words.inputValue(), "Said at the end.");
});

test("A blind round could not be answered with the keyboard alone.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const focused = (): Promise<string> =>
    page.evaluate(() => {
      const root = document.querySelector("[data-screen]")?.shadowRoot;
      return root?.activeElement?.className ?? "";
    });
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Which water do you like more?" }).waitFor();
  assert.match(await focused(), /blind-question/);
  await press(page, "1 2 z ArrowRight");
  await page.getByRole("heading", { name: "B", exact: true }).waitFor();
  await press(page, "1 Escape w");
  await page.keyboard.type("Because of 0 and 2.");
  await press(page, "Escape Enter");
  await page.getByRole("heading", { name: "Which frog do you like more?" }).waitFor();
  await press(page, "2 0");
  await page.getByRole("status").getByText("You see no difference.").waitFor();
  await round.kept(({ comparisons }) => comparisons?.[1]?.preference !== null);
  await page.keyboard.press("PageUp");
  await page.getByRole("button", { name: "Prefer A", pressed: true }).waitFor();
  await press(page, "2 Enter");
  await page.getByRole("heading", { name: "Your choices" }).waitFor();
  assert.match(await focused(), /blind-check/);
  assert.equal(round.answer()?.isFinished, false);
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "This round is finished" }).waitFor();
  assert.match(await focused(), /blind-reveal/);
  assert.deepEqual(preferencesIn(round), [
    { says: "prefers", option: optionAt(round, 0, 1)?.id },
    { says: "no-difference" },
  ]);
  assert.equal(round.answer()?.comparisons?.[0]?.words, "Because of 0 and 2.");
  await press(page, "1 0 Enter PageUp z");
  await page.getByRole("heading", { name: "This round is finished" }).waitFor();
});

test("A reload in the middle of a blind round lost a choice.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  await press(page, "Enter 2");
  await round.kept(({ comparisons }) => comparisons?.[0]?.preference !== null);
  await page.reload();
  await page.getByText("1 of 2 answered").waitFor();
  await press(page, "Enter PageUp");
  const chosen = page.getByRole("button", { name: "Prefer B", pressed: true });
  await chosen.waitFor();
  assert.equal(await chosen.count(), 1);
});

test("On a narrow page a blind round was wider than the screen.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, blindRound());
  await page.setViewportSize({ width: 390, height: 844 });
  const isInside = async (place: string): Promise<boolean> => {
    const boxes = await boxesOf(page, place);
    return boxes.length > 0 && boxes.every(({ left, right }) => left >= 0 && right <= 390);
  };
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Prefer A" }).waitFor();
  assert.ok(await isInside(".blind-question :is(.cap, .field, .small-picture, h1)"));
  await press(page, "1 z");
  await page.getByRole("heading", { name: "A", exact: true }).waitFor();
  assert.ok(await isInside(".blind-closer :is(.cap, .quiet, h1, .cell-1)"));
  await press(page, "Escape Enter 0 Enter Enter");
  await page.getByRole("heading", { name: "This round is finished" }).waitFor();
  assert.ok(await isInside(".blind-reveal :is(.field, .small-picture, h1, h3)"));
});

test("An older window of a blind round said that its choices are kept.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  await page.keyboard.press("Enter");
  const newer = await openBeside(page);
  await newer.getByRole("button", { name: "Begin" }).waitFor();
  await page.keyboard.press("1");
  await page.getByText("What you choose here is not saved.").waitFor();
  assert.deepEqual(preferencesIn(round), [null, null]);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { takenOver } from "../../core/conflict-status.ts";
import { allOnPage, leaksIn, preferencesIn } from "../../node/fixtures/blind-page.ts";
import {
  boxesOf,
  inBrowser,
  openPage,
  openRoundPage,
  press,
  untilLoaded,
  viewOf,
} from "../../node/fixtures/open-round.ts";
import { blindRound, smallRound, variedRound } from "../../node/fixtures/small-round.ts";
import type { PracticeRound } from "../../node/fixtures/temporary-round.ts";

const optionAt = (round: PracticeRound, question: number, place: number) =>
  round.answer()?.comparisons?.[question]?.options[place];

test("The page named an option before the end, or did not name it after.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const seen = [await allOnPage(page)];
  await page.getByRole("button", { name: "Begin" }).click();
  await untilLoaded(page);
  await page.getByRole("button", { name: "Prefer B" }).click();
  await page.getByRole("status").getByText("You prefer B.").waitFor();
  await page.getByRole("textbox", { name: "Your words" }).fill("It is calm.");
  seen.push(await allOnPage(page));
  await page.getByRole("button", { name: "Look closer at A" }).click();
  await page.getByRole("heading", { name: "A", exact: true }).waitFor();
  seen.push(await allOnPage(page));
  await page.getByRole("button", { name: "Back to the question" }).click();
  await page.getByRole("button", { name: "Next question" }).click();
  await untilLoaded(page);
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
    ["Quokka", ["Velvet marmalade.", "Brontosaurus."]],
    ["Walrus", ["Crimson origami.", "Triceratops."]],
  ]);
  const [about, doubt] = abouts.get(other?.name ?? "") ?? [];
  assert.match(
    cards[0] ?? "",
    new RegExp(
      `^A\\s+${other?.name}\\s+${about}\\s+Noon\\s+${about} At noon.\\s+The risk: ${doubt}$`,
    ),
  );
  assert.match(cards[1] ?? "", new RegExp(`^B\\s+${chosen?.name}\\s+Your choice\\s+`));
  assert.ok(cards[1]?.includes(abouts.get(chosen?.name ?? "")?.[0] ?? "missing"));

  await round.heard(({ name }) => name === "design-round.finished");
  const finished = round.events().find(({ name }) => name === "design-round.finished");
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

test(
  "A page from before a change of the options said that its choices are kept.",
  inBrowser,
  async (t) => {
    const { round, page } = await openRoundPage(t, blindRound());
    await press(page, "Enter");
    await round.stop();
    await page.keyboard.press("1");
    const told = page.getByRole("alert");
    await told.getByText("Not saved yet.").waitFor();
    round.change(blindRound({ questions: blindRound().questions.slice(1) }));
    const refused = page.waitForResponse(
      (response) => response.url().endsWith("/answer") && response.status() === takenOver,
    );
    await round.start();
    await told.getByText("The options have changed since this page was opened.").waitFor();
    await told.getByText("What you choose here is not saved.").waitFor();
    await refused;
    assert.deepEqual(preferencesIn(round), [null]);
    assert.equal(round.history().at(-1).sent.replies[0].preference.letter, "A");
    await press(page, "Enter 0 Enter Enter");
    assert.equal(await viewOf(page), "question", "a page that is over does not go on");
    await assert.rejects(
      page.getByRole("button", { name: "Next question" }).click({ timeout: 300 }),
      /Timeout/,
    );
    await page.getByRole("button", { name: "Go on here" }).click();
    await page.getByText("0 of 1 answered").waitFor();
  },
);

test(
  "On a narrow page the next question opened scrolled down, with its heading off screen.",
  inBrowser,
  async (t) => {
    const { page } = await openRoundPage(t, variedRound());
    await page.setViewportSize({ width: 390, height: 844 });
    const headingIsSeen = async (name: string): Promise<boolean> => {
      await page.getByRole("heading", { name }).waitFor();
      const [strip] = await boxesOf(page, ".strip");
      const [heading] = await boxesOf(page, ".round > main:not([hidden]) h1");
      return heading !== undefined && strip !== undefined && heading.top >= strip.bottom;
    };
    await page.getByRole("button", { name: "Begin" }).click();
    await untilLoaded(page);
    await page.getByRole("button", { name: "Prefer C" }).click();
    await page.getByRole("button", { name: "Next question" }).click();
    assert.ok(await headingIsSeen("Which sky do you like more?"));
  },
);

test("In the closer view only a key could change the moment.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, variedRound());
  await press(page, "Enter PageDown z");
  const closer = page.locator(".blind-closer");
  const dusk = closer.getByRole("radio", { name: "Dusk" });
  await dusk.click();
  await page.keyboard.press("ArrowRight");
  await closer.getByRole("heading", { name: "B", exact: true }).waitFor();
  assert.ok(await dusk.isChecked());
  await page.keyboard.press("s");
  assert.ok(await closer.getByRole("radio", { name: "Noon" }).isChecked());
});

test(
  "In the closer view nothing told a screen reader which option is seen.",
  inBrowser,
  async (t) => {
    const { page } = await openRoundPage(t, blindRound());
    await press(page, "Enter z");
    const closer = page.locator(".blind-closer");
    await closer.getByRole("heading", { name: "A", exact: true }).waitFor();
    const told = (): Promise<string[]> => closer.locator("[aria-live=polite]").allInnerTexts();
    assert.deepEqual(await told(), ["A"]);
    await page.keyboard.press("ArrowRight");
    await closer.getByRole("heading", { name: "B", exact: true }).waitFor();
    assert.deepEqual(await told(), ["B"]);
    await page.getByRole("main", { name: "Look closer at B" }).waitFor();
  },
);

test(
  "Nobody saw that an option has more pictures than the one beside its question.",
  inBrowser,
  async (t) => {
    const { page } = await openRoundPage(t, variedRound());
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Prefer C" }).waitFor();
    assert.equal(await page.getByText("Shown: 1 of 2").count(), 3);
    assert.equal(
      await page.getByRole("button", { name: /^Look closer at [ABC]\. Shown: 1 of 2$/ }).count(),
      3,
    );
    await page.keyboard.press("PageDown");
    await page.getByRole("heading", { name: "Which sky do you like more?" }).waitFor();
    assert.equal(await page.getByText("Shown: 1 of").count(), 0);
  },
);

test("Of three options, the page asked for the one that is liked more.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, variedRound());
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Prefer C" }).waitFor();
  const asked = page.getByText(/^Choose the one/).filter({ visible: true });
  assert.equal(await asked.innerText(), "Choose the one you like most.");
  await page.keyboard.press("PageUp");
  await page.getByRole("heading", { name: "Which call do you like more?" }).waitFor();
  assert.equal(await asked.innerText(), "Choose the one you like more.");
});

test(
  "A sound could not be played beside its question, or two were heard at once.",
  inBrowser,
  async (t) => {
    const { page } = await openRoundPage(t, variedRound());
    await press(page, "Enter PageUp");
    await page.getByRole("heading", { name: "Which call do you like more?" }).waitFor();
    const sounds = (): Promise<{ isPaused: boolean; now: number }[]> =>
      page
        .locator("audio")
        .evaluateAll((all) =>
          all.map((one) => ({
            isPaused: (one as HTMLAudioElement).paused,
            now: (one as HTMLAudioElement).currentTime,
          })),
        );
    const isPaused = (): Promise<boolean[]> =>
      sounds().then((all) => all.map((one) => one.isPaused));
    assert.deepEqual(await isPaused(), [true, true]);
    const play = page.getByRole("button", { name: "Play", exact: true });
    await play.first().click();
    await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
    assert.deepEqual(await isPaused(), [false, true]);
    const places = page.getByRole("slider", { name: "Place in time" });
    await places.first().fill("0.5");
    const [first] = await sounds();
    assert.ok((first?.now ?? 0) >= 2, `It jumped to ${first?.now} of 4 seconds.`);
    await play.last().click();
    await page.waitForFunction(() => {
      const root = document.querySelector("[data-screen]")?.shadowRoot;
      const [one, other] = root?.querySelectorAll("audio") ?? [];
      return one?.paused && other?.paused === false;
    });
    await page.getByRole("button", { name: "Look closer at B" }).click();
    await page.getByRole("main", { name: "Look closer at B" }).waitFor();
    assert.ok((await isPaused()).slice(-2).every(Boolean));
  },
);

test("On a narrow page the closer view lost the place in the question.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, variedRound());
  await page.setViewportSize({ width: 390, height: 600 });
  await page.keyboard.press("Enter");
  const look = page.getByRole("button", { name: "Look closer at C" });
  await look.waitFor();
  const question = page.locator(".blind-question");
  const place = (): Promise<number> => question.evaluate(({ scrollTop }) => scrollTop);
  await question.evaluate((node) => node.scrollTo(0, 250));
  assert.equal(await place(), 250);
  await press(page, "z Escape");
  assert.equal(await place(), 250, "after a key");
  await look.click();
  await page.getByRole("button", { name: "Back to the question" }).click();
  assert.ok((await place()) >= 250, "after a click");
  await untilLoaded(page);
  await page.getByRole("button", { name: "Prefer C" }).click();
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("heading", { name: "Which sky do you like more?" }).waitFor();
  assert.equal(await place(), 0, "another question begins at its top");
});

test("A screen reader could not tell which sound is A, and which is B.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, variedRound());
  await press(page, "Enter PageUp");
  for (const letter of ["A", "B"]) {
    const own = page.getByRole("group", { name: letter, exact: true });
    await own.getByRole("button", { name: `Prefer ${letter}` }).waitFor();
    assert.equal(await own.getByRole("button", { name: "Play", exact: true }).count(), 1);
    assert.equal(await own.getByRole("slider", { name: "Place in time" }).count(), 1);
  }
});

test("The page stayed empty until every film and sound was loaded.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, variedRound());
  await page.route("**/shows/**", () => undefined);
  await page.reload();
  await page.getByRole("button", { name: "Begin" }).click();
  assert.equal(await viewOf(page), "question");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("Each opening kept another copy of every film and sound.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, variedRound());
  await page.addInitScript(() => {
    const make = URL.createObjectURL;
    URL.createObjectURL = (thing) => {
      document.documentElement.dataset["copies"] = "some";
      return make.call(URL, thing);
    };
  });
  await page.reload();
  await page.getByRole("button", { name: "Begin" }).waitFor();
  await press(page, "Enter PageUp");
  await page.getByRole("heading", { name: "Which call do you like more?" }).waitFor();
  const sources = await page
    .locator("audio")
    .evaluateAll((all) => all.map((one) => new URL((one as HTMLAudioElement).src).protocol));
  assert.deepEqual(sources, ["http:", "http:"]);
  assert.equal(await page.locator("html").getAttribute("data-copies"), null);
});

const played = (page: Page): Promise<boolean[]> =>
  page
    .locator("audio")
    .evaluateAll((all) => all.map((one) => !(one as HTMLAudioElement).paused).filter(Boolean));
const waysTo: Readonly<Record<string, string>> = {
  start: "",
  question: "Enter PageUp 0",
  closer: "Enter PageUp z",
  check: "Enter 1 Enter 1 Enter 1 Enter",
  reveal: "Enter 1 Enter 1 Enter 1 Enter Enter",
};
for (const [view, keys] of Object.entries(waysTo)) {
  test(
    `A page that was replaced went on by itself, or took input: ${view}.`,
    inBrowser,
    async (t) => {
      const { round, page } = await openRoundPage(t, variedRound());
      if (keys) {
        await press(page, keys);
      }
      await page.locator(`.round[data-view="${view}"]`).waitFor();
      const play = page.getByRole("button", { name: "Play", exact: true }).first();
      const hasSound = ["question", "closer", "reveal"].includes(view);
      if (hasSound) {
        await play.click();
        await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
        assert.deepEqual(await played(page), [true]);
      }
      if (keys.includes("1")) {
        await round.kept(({ comparisons = [] }) => comparisons.every((one) => one.preference));
      }
      if (view === "question") {
        await page.getByText("You can change it until you finish.").waitFor();
        await round.kept(({ comparisons }) => comparisons?.at(-1)?.preference !== null);
      }
      const kept = round.answer();

      const newer = await openPage(t, page.url());
      await page.getByText("What you choose here is not saved.").waitFor();
      assert.deepEqual(await played(page), []);
      if (["question", "closer"].includes(view)) {
        assert.equal(await page.locator(`.blind-${view} .blind-told`).textContent(), "");
      }
      const main = page.locator(".round > main:not([hidden])");
      assert.equal(await main.evaluate((node) => (node as HTMLElement).inert), true);
      await press(page, "1 Enter w x");
      assert.equal(await viewOf(page), view);
      assert.deepEqual(round.answer(), kept);
      assert.equal(await newer.getByRole("alert").count(), 0, "the newer page goes on");
    },
  );
}

test(
  "A replaced page never heard of it once another round had used its port.",
  inBrowser,
  async (t) => {
    const { round, page } = await openRoundPage(t, blindRound());
    for (const other of [smallRound(), blindRound({ id: "blind-2" })]) {
      await round.stop();
      round.change(other);
      const refused = page.waitForResponse("**/replaced/**");
      await round.start();
      assert.equal((await refused).status(), 404);
    }
    assert.equal(await page.getByRole("alert").count(), 0);
    await round.stop();
    round.change(blindRound());
    const newer = await openPage(t, await round.start());
    await page.getByText("What you choose here is not saved.").waitFor();
    assert.equal(await newer.getByRole("alert").count(), 0, "the newer page goes on");
  },
);

test("A reply that came late brought a replaced page back to life.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  await press(page, "Enter 0 Enter 0 Enter");
  await round.kept(({ comparisons = [] }) => comparisons.every((one) => one.preference));
  const replaced = Promise.withResolvers<void>();
  const arrived = page.waitForResponse("**/answer");
  await page.route("**/answer", async (route) => {
    const response = await route.fetch();
    await replaced.promise;
    await route.fulfill({ response });
  });
  await page.keyboard.press("Enter");
  await round.kept(({ isFinished }) => isFinished);
  await openPage(t, page.url());
  const told = page.getByText("What you choose here is not saved.");
  await told.waitFor();
  replaced.resolve();
  await (await arrived).finished();
  await page.evaluate(() => new Promise((done) => setTimeout(done)));
  assert.equal(await viewOf(page), "check");
  assert.ok(await told.isVisible());
});

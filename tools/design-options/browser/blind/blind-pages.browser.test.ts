import assert from "node:assert/strict";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import type { Page } from "playwright-core";

import type { BlindOpening } from "../../core/blind-round.ts";
import { allOnPage, leaksIn, preferencesIn } from "../../node/fixtures/blind-page.ts";
import {
  boxesOf,
  engines,
  inBrowser,
  openPage,
  press,
  untilLoaded,
  viewOf,
} from "../../node/fixtures/open-round.ts";
import { blindPages, blindRoundOfPages } from "../../node/fixtures/small-pages.ts";
import { openPracticeRound } from "../../node/fixtures/temporary-round.ts";

async function openPages(
  t: TestContext,
  { engine, more = [] }: { engine?: keyof typeof engines; more?: readonly string[] } = {},
) {
  let page: Page | undefined;
  t.after(() => page?.close());
  const round = openPracticeRound(blindRoundOfPages());
  for (const [file, content] of Object.entries(blindPages)) {
    round.put(join(round.folder, file), content);
  }
  page = await openPage(t, await round.start(...more), engine && engines[engine]);
  return { round, page };
}

for (const engine of ["chromium", "firefox"] as const) {
  const inEngine = { ...engines[engine].inBrowser, timeout: 60_000 };

  test(
    `${engine}: Two pages could not be compared blind from the first choice to the names.`,
    inEngine,
    async (t) => {
      const { round, page } = await openPages(t, { engine });
      const sent: Promise<string>[] = [];
      page.on("response", (response) => {
        const headers = response.allHeaders().then((all) => JSON.stringify(all));
        sent.push(headers.then((all) => `${response.url()} ${all}`));
      });
      await page.reload();
      await page.locator('.round[data-view="start"]').waitFor();
      await press(page, "Enter");
      const small = page.frameLocator(".blind-tile:first-child iframe");
      await small.getByText("Harbor at 1280").waitFor({ state: "attached" });
      await press(page, "1");
      await page.getByRole("status").getByText("You prefer A.").waitFor();
      const seen = [await allOnPage(page)];

      await page.getByRole("button", { name: "Look closer at B" }).click();
      await page.getByRole("heading", { name: "B", exact: true }).waitFor();
      await untilLoaded(page);
      seen.push(await allOnPage(page));
      await page.getByRole("button", { name: "Enlarge B" }).click();
      const inside = page.frameLocator(".enlarged iframe");
      await inside.getByText("Harbor at 1280").waitFor();
      seen.push(await allOnPage(page));
      await inside.getByRole("button").click();
      await inside.getByText("Rang 1").waitFor();
      await inside.getByLabel("Ship").click();
      await page.keyboard.type("1 0 w z");
      assert.equal(await inside.getByLabel("Ship").inputValue(), "1 0 w z");
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.locator(".enlarged").waitFor({ state: "hidden" });
      assert.equal(await viewOf(page), "closer");
      await press(page, "0");
      await page.getByRole("button", { name: "No difference", pressed: true }).waitFor();
      await press(page, "2");
      await page.getByRole("button", { name: "Prefer B", pressed: true }).waitFor();

      await press(page, "e");
      await inside.getByLabel("Ship").click();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await press(page, "z w");
      await page.keyboard.type("It is calm.");
      await press(page, "Escape Enter");
      await page.getByRole("heading", { name: "Your choices" }).waitFor();
      seen.push(await allOnPage(page), ...(await Promise.all(sent)));
      assert.deepEqual(seen.flatMap(leaksIn), []);

      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "This round is finished" }).waitFor();
      const chosen = round.answer()?.comparisons?.[0]?.options[1];
      await page.getByText(`You preferred ${chosen?.name}.`).waitFor();
      assert.deepEqual(preferencesIn(round), [{ says: "prefers", option: chosen?.id }]);
      assert.equal(round.answer()?.comparisons?.[0]?.words, "It is calm.");
      const file = Object.keys(blindPages)[chosen?.id === "hedgehog" ? 0 : 1] ?? "";
      const words = file.includes("lighthouse") ? "Ring the bell" : "Sound the horn";
      const shown = page.frameLocator(".blind-card[data-chosen] iframe");
      await shown.getByText(words).waitFor({ state: "attached" });
    },
  );

  test(
    `${engine}: A choice was taken before every page was there, or while one is missing.`,
    inEngine,
    async (t) => {
      const { round, page } = await openPages(t, { engine });
      const opened = page.waitForResponse("**/opening");
      await page.reload();
      const { plan }: BlindOpening = await (await opened).json();
      const [first, last] = plan.questions[0]?.options.map(({ shows }) => shows[0]?.address) ?? [];
      const isFirstThere = page.waitForResponse(`**${first}`);
      const isLetThrough = Promise.withResolvers<void>();
      await page.route(`**${last}`, async (route) => {
        await isLetThrough.promise;
        await route.continue();
      });
      await page.locator('.round[data-view="start"]').waitFor();
      await page.keyboard.press("Enter");
      const told = page.locator(".blind-question").getByRole("status");
      await (await isFirstThere).finished();
      await page.keyboard.press("1");
      await told.getByText("The options are still loading.").waitFor();
      isLetThrough.resolve();
      await told.getByText("Choose the one you like more.").waitFor();
      assert.deepEqual(preferencesIn(round), [null]);

      const [file, aside] = ["pages/lighthouse.html", "aside"].map((name) =>
        join(round.folder, name),
      ) as [string, string];
      await page.reload();
      await page.locator('.round[data-view="start"]').waitFor();
      renameSync(file, aside);
      await page.keyboard.press("Enter");
      await told.getByText("A file of this round is missing or cannot be read.").waitFor();
      await press(page, "1 2 0");
      assert.deepEqual(preferencesIn(round), [null]);
      assert.deepEqual(leaksIn(await allOnPage(page)), []);
      renameSync(aside, file);
      await told.getByText("Choose the one you like more.").waitFor();
      await press(page, "0");
      await round.kept(({ comparisons }) => comparisons?.[0]?.preference !== null);
    },
  );
}

test("In practice, or on a narrow page, a blind page was not seen.", inBrowser, async (t) => {
  const { page } = await openPages(t, { more: ["--practice"] });
  await page.setViewportSize({ width: 390, height: 844 });
  await press(page, "Enter");
  const small = page.frameLocator(".blind-tile:last-child iframe");
  await small.getByText("Harbor at 1280").waitFor({ state: "attached" });
  const isInside = async (place: string, count: number): Promise<boolean> => {
    const boxes = await boxesOf(page, place);
    const areWide = boxes.every(
      ({ left, right, top, bottom }) =>
        right - left > 300 && bottom - top > 100 && left >= 0 && right <= 390,
    );
    return boxes.length === count && areWide;
  };
  assert.ok(await isInside(".blind-tile .small-page", 2));
  await press(page, "z");
  assert.ok(await isInside(".blind-closer .page-view .small-page", 1));
});

import assert from "node:assert/strict";
import { basename, join } from "node:path";
import { test } from "node:test";

import { openPictureCopies } from "@melodic-software/image-resizing";
import { personAt } from "@melodic-software/screen-feedback/fixtures/person.ts";
import type { Page } from "playwright-core";

import { boxesOf, inBrowser, openRoundPage, press } from "../../node/fixtures/open-round.ts";
import { silentSound } from "../../node/fixtures/silent-sound.ts";
import { smallRound } from "../../node/fixtures/small-round.ts";
import { percentOf } from "../media/piece.ts";

type Round = Awaited<ReturnType<typeof openRoundPage>>["round"];
const clickPicture = (page: Page): Promise<void> => page.mouse.click(400, 300);
const spotsIn = (round: Round) =>
  (round.answer()?.questions ?? []).flatMap(({ options }) => options.flatMap(({ spots }) => spots));

async function pictureBox(page: Page) {
  const [box] = await boxesOf(page, ".cell-1 .pane img");
  assert.ok(box);
  const { left, top, right, bottom } = box;
  return { left, top, width: right - left, height: bottom - top };
}

test("What was marked in a picture was missing in the finished answer.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  await press(page, "2 n");
  await clickPicture(page);
  await person.write("This ring.");
  const explained = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".kind [title], .kind [aria-description]")].map(
      (one) => one.title || one.ariaDescription,
    ),
  );
  assert.deepEqual(explained, [
    "It goes into the next round, also if the rest gets a No.",
    "It gets repaired, if the rest gets a Yes or an Almost.",
  ]);
  await person.press("Keep this");
  await person.press("Add");
  await person.seesNoKey("Add");
  await person.shows(["1"]);
  await press(page, "r");
  await page.getByRole("heading", { name: "What you keep" }).waitFor();
  await page.getByText("This ring.").first().waitFor();
  await page.getByRole("button", { name: "Finish this round" }).click();
  await page.getByText("This round is finished").waitFor();
  await person.shows([]);
  const [spot, ...others] = spotsIn(round);
  assert.equal(others.length, 0);
  assert.deepEqual(
    [basename(spot?.file ?? "", ".png"), spot?.shows, spot?.means, spot?.words],
    ["ripples", "Drawn", "keep", "This ring."],
  );
  assert.equal(round.verdicts()["water/ripples"], "no");
  assert.equal(round.answer()?.isFinished, true);
});

test("A spot lay elsewhere in another window, or after coming closer.", inBrowser, async (t) => {
  const crop = { left: 0.25, top: 0.25, width: 0.5, height: 0.5 };
  const canCrop = await openPictureCopies("").canMake();
  const seen = canCrop ? crop : { left: 0, top: 0, width: 1, height: 1 };
  const share = { right: 0.6, down: 0.4 };
  const { round, page } = await openRoundPage(t, smallRound({ crop }));
  const person = await personAt(page);
  await page.keyboard.press("2");
  const away: number[][] = [];
  const sizes = [
    [1280, 720],
    [390, 800],
    [2560, 1440],
  ] as const;
  for (const [index, [width, height]] of sizes.entries()) {
    await page.setViewportSize({ width, height });
    for (const isCloser of [false, true]) {
      if (isCloser) {
        await page.keyboard.press("z");
      }
      const box = await pictureBox(page);
      const at = { x: box.left + share.right * box.width, y: box.top + share.down * box.height };
      if (index === 0 && !isCloser) {
        await page.mouse.click(at.x, at.y);
        await person.write("Here");
        await person.press("Add");
        await person.seesNoKey("Add");
      }
      await person.shows(["1"]);
      const pin = await person.pinAt("1");
      away.push([Math.round(pin.x - at.x), Math.round(pin.y - at.y)]);
      if (isCloser) {
        await page.keyboard.press("z");
      }
    }
  }
  const [first = []] = away;
  for (const one of away) {
    assert.ok(
      one.every((gap, axis) => Math.abs(gap - (first[axis] ?? 0)) <= 2),
      JSON.stringify(away),
    );
  }
  await round.saved("water/ripples", ({ spots: [spot] }) => spot?.words === "Here");
  const wanted = percentOf([share.right, share.down], seen);
  const [{ point = [] } = {}] = spotsIn(round);
  assert.ok(
    wanted.every((one, axis) => Math.abs(one - (point[axis] ?? 0)) <= 0.5),
    `${point} in place of ${wanted}`,
  );
});

test("A remark on a sound forgot its second.", inBrowser, async (t) => {
  const [water, ...others] = smallRound().questions;
  const [today, ripples] = water?.options ?? [];
  const shows = [{ name: "Rain", file: "pictures/rain.wav" }];
  const questions = [{ ...water, options: [today, { ...ripples, shows }] }, ...others];
  const { round, page } = await openRoundPage(t, smallRound({ questions }), {
    prepare: (one) => one.put(join(one.folder, "pictures/rain.wav"), silentSound(4)),
  });
  const person = await personAt(page);
  await page.keyboard.press("2");
  const secondNow = (): Promise<number> =>
    page.locator("audio").evaluate((one: HTMLAudioElement) => one.currentTime);
  await page.waitForFunction(
    () =>
      document.querySelector("[data-screen]")?.shadowRoot?.querySelector("audio")?.duration === 4,
  );
  const [screen] = await boxesOf(page, ".cell-1 .player-screen");
  assert.ok(screen);
  const at = (part: number): [number, number] => [
    screen.left + part * (screen.right - screen.left),
    (screen.top + screen.bottom) / 2,
  ];
  await page.mouse.click(...at(0.75));
  await person.sees("Rain, at 0:03");
  await person.write("Too loud");
  await person.press("Change this");
  await person.press("Add");
  await person.seesNoKey("Add");
  await round.saved("water/ripples", ({ spots: [spot] }) => spot?.means === "change");
  const [{ shows: sound = "", seconds = 0, point: [right] = [0] } = {}] = spotsIn(round);
  assert.deepEqual([sound, seconds, Math.round(right)], ["Rain", 3, 75]);

  await page.mouse.click(...at(0.25));
  await person.seesKey("Add");
  await page.keyboard.press("Escape");
  await person.seesNoKey("Add");
  assert.equal(await secondNow(), 1);
  const { x, y } = await person.pinAt("1");
  await page.mouse.click(x, y);
  assert.equal(await person.words("Comment"), "Too loud");
  assert.equal(await secondNow(), 3);
});

test("Half a sentence at a spot was lost when the round was closed.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  const person = await personAt(page);
  await page.keyboard.press("2");
  await clickPicture(page);
  await person.write("Less of");
  await page.reload();
  await round.saved("water/ripples", ({ spots: [spot] }) => spot?.words === "Less of");
  await page.locator(".round[data-view]").waitFor();
  await page.keyboard.press("2");
  await person.shows(["1"]);
  const { x, y } = await person.pinAt("1");
  await page.mouse.click(x, y);
  assert.equal(await person.words("Comment"), "Less of");
  await person.write(" this");
  await round.saved("water/ripples", ({ spots: [spot] }) => spot?.words === "Less of this");
  assert.equal(spotsIn(round).length, 1);
});

test(
  "After a spot as the first answer, the way to the result was missing.",
  inBrowser,
  async (t) => {
    const { page } = await openRoundPage(t);
    const person = await personAt(page);
    const result = page.getByRole("button", { name: "See the result" });
    await page.keyboard.press("2");
    await clickPicture(page);
    await person.seesKey("Add");
    assert.equal(await result.isVisible(), false);
    await person.write("This ring.");
    await result.waitFor();
    assert.equal(await person.words("Comment"), "This ring.");
    await person.press("Delete");
    await result.waitFor({ state: "hidden" });
  },
);

test("A click by mistake left a spot, or its letters gave an answer.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  const person = await personAt(page);
  await page.keyboard.press("2");
  await clickPicture(page);
  await person.seesKey("Add");
  await page.keyboard.press("Escape");
  await person.seesNoKey("Add");
  await person.shows([]);
  await clickPicture(page);
  await person.write("yes or no");
  await round.saved("water/ripples", ({ spots: [spot] }) => spot?.words === "yes or no");
  assert.deepEqual(round.verdicts(), {});
  await person.press("Delete");
  await person.seesNoKey("Add");
  await page.keyboard.press("u");
  await round.saved("water/ripples", ({ verdict }) => verdict === "almost");
  assert.deepEqual(spotsIn(round), []);
});

test("A comment stayed open beside another option.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  const person = await personAt(page);
  await page.keyboard.press("2");
  await clickPicture(page);
  await person.write("This ring.");
  await page.locator(".option:nth-child(3)").click();
  await page.getByRole("heading", { name: "Glints" }).waitFor();
  await person.seesNoKey("Add");
  await person.shows([]);
  await page.keyboard.press("y");
  await round.saved("water/glints", ({ verdict }) => verdict === "yes");
  await page.keyboard.press("2");
  await person.shows(["1"]);
  assert.deepEqual(
    spotsIn(round).map(({ words }) => words),
    ["This ring."],
  );
});

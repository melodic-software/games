import assert from "node:assert/strict";
import { test } from "node:test";

import {
  boxesOf,
  doMeet,
  inBrowser,
  openPage,
  openRoundPage,
  press,
} from "../node/fixtures/open-round.ts";
import { smallRound, withGame } from "../node/fixtures/small-round.ts";
import { openPracticeRound } from "../node/fixtures/temporary-round.ts";

test("The large picture got smaller from the second option on.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  await page.getByRole("button", { name: "2. Which frog?" }).click();
  const widthOf = async (place: string): Promise<number> =>
    Math.round((await page.locator(place).boundingBox())?.width ?? 0);
  const seen: number[][] = [];
  for (const key of ["1", "2", "1"]) {
    await page.keyboard.press(key);
    await page.locator(`.option:nth-child(${key})[aria-current="true"]`).waitFor();
    seen.push([await widthOf(".cell-1"), await widthOf(".cell-1 .pane")]);
  }
  const [[whole = 0] = []] = seen;
  assert.ok(whole > 700, String(whole));
  assert.deepEqual(seen, Array(3).fill([whole, whole]));
});

test("Coming closer was lost at the next option.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  const closeness = async (): Promise<number> => {
    const pane = page.locator(".cell-1 .pane:visible").first();
    const [picture, window] = [await pane.locator("img").boundingBox(), await pane.boundingBox()];
    return (picture?.width ?? 0) / (window?.width ?? 1);
  };
  const show = async (key: string): Promise<number> => {
    await page.keyboard.press(key);
    await page.locator(`.option:nth-child(${key})[aria-current="true"]`).waitFor();
    return closeness();
  };
  await page.getByRole("button", { name: "2. Which frog?" }).click();
  const whole = await show("1");
  await page.keyboard.press("z");
  const near = await closeness();
  assert.ok(near > 2 * whole, `${near} beside ${whole}`);
  assert.deepEqual([await show("2"), await show("1")], [near, near]);
  await page.keyboard.press("PageUp");
  assert.equal(await show("2"), whole, "another question starts with the whole picture");
});

test("The pictures lay on the last line of the words above them.", inBrowser, async (t) => {
  const [water, frog] = smallRound().questions;
  const look = "Look at the whole frog, and at how it goes with the leaves";
  const moment = `${look} below it. ${look} below it. ${look}. Then look at the bank again.`;
  const options = [...(frog?.options ?? []), { ...frog?.options[0], id: "moss", name: "Moss" }];
  const { page } = await openRoundPage(
    t,
    smallRound({
      questions: [
        water,
        { ...frog, question: "Which frog do you want to see on all the leaves?", moment, options },
      ],
    }),
  );
  for (const key of ["PageDown", "1", "PageUp", "PageDown"]) {
    await page.keyboard.press(key);
  }
  const boxOf = async (place: string) => {
    const box = await page.locator(place).boundingBox();
    return { top: box?.y ?? 0, bottom: (box?.y ?? 0) + (box?.height ?? 0) };
  };
  const words = await boxOf(".beside-words");
  const first = await boxOf(".beside-tiles .tile:first-child");
  const last = await boxOf(".beside-tiles .tile:last-child");
  assert.ok(first.top >= words.bottom, `${first.top} is above ${words.bottom}`);
  assert.ok(last.bottom <= 720, `${last.bottom} is below the window`);
});

test("The name of a picture and its red key hid a part of the picture.", inBrowser, async (t) => {
  const [water, frog] = smallRound().questions;
  const [today, ripples] = water?.options ?? [];
  const [drawn] = ripples?.shows ?? [];
  const shows = ["One", "Two", "Three"].map((name) => ({ ...drawn, name }));
  const questions = [
    { ...water, options: [today, ripples, { ...ripples, id: "many", shows }] },
    frog,
  ];
  const { page } = await openRoundPage(t, smallRound({ ...withGame, questions }));
  const seen: number[] = [];
  for (const key of ["1", "2", "3"]) {
    await page.keyboard.press(key);
    await page.locator(`.option:nth-child(${key})[aria-current="true"]`).waitFor();
    const pictures = await boxesOf(page, ".cell .pane");
    const others = await boxesOf(page, ".picture-name, .picture-keys button, .cell figcaption");
    seen.push(pictures.length);
    assert.ok(others.length > pictures.length, "each picture has a name, and one has the key");
    const lying = others.filter((other) => pictures.some((one) => doMeet(one, other)));
    assert.deepEqual(lying, [], `option ${key}`);
  }
  assert.deepEqual(seen, [1, 2, 3]);
});

test("With the largest letters, pictures and words were cut off.", inBrowser, async (t) => {
  const question = "How should all of the many small frogs look in the water?";
  const [water, frog] = smallRound().questions;
  const longWords = "Each ring runs out from a leaf and meets the one beside it. ".repeat(5);
  const options = (water?.options ?? [])
    .filter(({ isToday }) => !isToday)
    .map((option) => ({ ...option, about: longWords }));
  const { page } = await openRoundPage(
    t,
    smallRound({
      ...withGame,
      before: Array(4).fill(longWords.slice(0, 118)),
      questions: [{ ...water, question, options }, frog],
    }),
  );
  await page.keyboard.press("?");
  await page.getByRole("radio", { name: "Largest" }).click();
  await page.keyboard.press("Escape");
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.keyboard.press("o");
    await page.locator('.round[data-view="start"]').waitFor();
    const [begin] = await boxesOf(page, ".begin .button");
    assert.ok(
      begin && begin.top > 0 && begin.bottom <= height,
      `${width}: ${JSON.stringify(begin)}`,
    );
    await page.keyboard.press("1");
    await page.locator('.round[data-view="answering"]').waitFor();
    const size = `${width}x${height}`;
    const [answer] = await boxesOf(page, ".answer");
    const inside = await boxesOf(page, ".answer .field, .answer .button, .answer h1");
    assert.ok(answer);
    for (const box of [...inside, ...(await boxesOf(page, ".cell, .under-picture *"))]) {
      assert.ok(box.left >= 0 && box.right <= width, `${size}: ${JSON.stringify(box)}`);
    }
    for (const { bottom } of inside) {
      assert.ok(bottom <= answer.bottom, `${size}: ${bottom} is below ${answer.bottom}`);
    }
    const title = page.locator(".strip-question");
    assert.equal(await title.textContent(), question);
    const isCut = await title.evaluate(
      (node) => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight + 1,
    );
    assert.equal(isCut, false, size);
    const [{ left = 0, top = 0 } = {}] = await boxesOf(page, ".cell .pane");
    await page.mouse.click(left + 60, top + 60);
    const [done] = await boxesOf(page, ".pin-card footer .go");
    assert.ok(done && done.top > 0 && done.bottom <= height, `${size}: ${JSON.stringify(done)}`);
    await page.keyboard.press("Escape");
    const [strip] = await boxesOf(page, ".strip");
    const [words] = await boxesOf(page, ".strip-question");
    assert.ok(strip && words && words.bottom <= strip.bottom && words.top >= 0, size);
  }
});

test(
  "With the largest letters, options side by side ran out of the window.",
  inBrowser,
  async (t) => {
    const page = await openPage(t, `${await openPracticeRound().start()}?letters=largest`);
    await page.keyboard.press("a");
    const parts = await boxesOf(page, ".beside :is(.tile, .button, h1)");
    assert.equal(parts.length, 5);
    assert.deepEqual(
      parts.filter(({ left, right }) => left < 0 || right > 1280),
      [],
    );
  },
);

test("In a narrow window a field covered its hint.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  await press(page, "2");
  for (const [width, height] of [
    [1280, 720],
    [1000, 700],
    [700, 900],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const fields = await boxesOf(page, ".labeled .field");
    const others = await boxesOf(
      page,
      ".labeled small, .labeled > span:first-child, .answer footer",
    );
    assert.equal(fields.length, 2);
    assert.deepEqual(
      others.filter((other) => fields.some((field) => doMeet(field, other))),
      [],
      `${width}x${height}`,
    );
  }
});

test("The last page cut off the edges of what was chosen.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  await press(page, "2 y 3 n r");
  await page.getByRole("button", { name: "Finish this round" }).click();
  await page.getByText("Yes to Ripples. No to Glints.").waitFor();
  const picture = page.locator(".ending-pictures img");
  assert.equal(await picture.evaluate((node) => getComputedStyle(node).objectFit), "contain");
  const [seen] = await boxesOf(page, ".ending-pictures img");
  const [name] = await boxesOf(page, ".ending-pictures figcaption");
  assert.ok(seen && name && !doMeet(seen, name));
});

test("The hint of a key in a head or a row had only a line below.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  const framesOf = (place: string): Promise<boolean[]> =>
    page
      .locator(place)
      .evaluateAll((hints) =>
        hints.map((hint) => / 0px 0px 0px 1px inset$/.test(getComputedStyle(hint).boxShadow)),
      );
  assert.deepEqual(await framesOf(".quiet-button:visible kbd"), [true]);
  await page.getByRole("button", { name: "2. Which frog?" }).click();
  await page.keyboard.press("2");
  await page.locator('.option:nth-child(2)[aria-current="true"]').waitFor();
  const inRows = await framesOf(".quiet-button:visible kbd");
  assert.ok(inRows.length > 1 && !inRows.includes(false), String(inRows));
});

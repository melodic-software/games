import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { type Person, personAt } from "./fixtures/person.ts";
import { stageWith, useTool } from "./fixtures/stage.ts";

const rows = ["Harbor", "Northgate", "Quarry", "Mill", "Foundry"]
  .map((one) => `<tr><td>${one}</td><td>2.1 kg</td><td>Late</td></tr>`)
  .join("");
const orders = `<style>body{font:15px sans-serif;margin:24px}td{padding:8px 60px 8px 0}</style><h1>Orders</h1><button>New order</button><table>${rows}</table>`;
const said = [
  ["h1", "This color is hard to read"],
  ["button", "Make this larger, and leave the pictures as they are when the window is small"],
  ["td", "Move it up"],
  ["tr:last-child td", "It jumps when I move the mouse"],
] as const;
const folder = process.env.TRIAL_PICTURES ?? "/tmp/trial-pictures";
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${folder}/${name}.png` });
};

async function commentOn(page: Page, person: Person, selector: string, words: string) {
  const box = await page.locator(selector).first().boundingBox();
  assert.ok(box, selector);
  await useTool(page, person, "Point");
  await person.mark(box.x + 6, box.y + 6);
  await person.write(words);
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  await page.keyboard.press("Escape");
  await person.isOff("Point");
}

test("look", { timeout: 200_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, ask } = await stageWith(cleanUp, orders);
  const person = await personAt(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const [first, second, third, last] = said;
  for (const [selector, words] of [first, second, third]) {
    await commentOn(page, person, selector, words);
  }
  await person.press("Send all");
  await person.seesNoKey("Send all");
  await commentOn(page, person, ...last);
  const [{ id }] = (await ask({ word: "listen" })).batches;
  await ask({ word: "ack", batch: id });
  await ask({
    word: "reply",
    replies: [
      {
        comment: "c1",
        status: "question",
        text: "Changed in 8 places. Should the old name stay as well, or can it go with all its uses?",
      },
      { comment: "c2", status: "in-progress", text: "Changing the size" },
    ],
  });
  await shoot(page, "1280-corner");
  await person.press("Sort");
  await shoot(page, "sort");
  await page.keyboard.press("Escape");
  await person.press("Settings");
  await shoot(page, "settings");
  await page.keyboard.press("Escape");
  for (const place of ["Left side", "Bottom side", "Top left", "Loose", "Bottom right"]) {
    await person.press("Place");
    await person.press(place);
    await shoot(page, `1280-${place.toLowerCase().replace(" ", "-")}`);
  }
  for (const [width, height] of [
    [390, 844],
    [2560, 1300],
    [3840, 2000],
  ] as const) {
    await page.setViewportSize({ width, height });
    await shoot(page, String(width));
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await person.look((root) => [...root.querySelectorAll<HTMLElement>(".thread")][0]?.click());
  await person.sees("Send now");
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [2560, 1300],
    [3840, 2000],
  ] as const) {
    await page.setViewportSize({ width, height });
    await shoot(page, `${width}-conversation`);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await person.press("In a window of its own");
  await shoot(page, "1280-own-window");
  assert.equal((await ask({ word: "comments" })).comments.length, 3);
});

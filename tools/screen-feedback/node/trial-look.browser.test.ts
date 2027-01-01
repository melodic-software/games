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

const shootFile = async (page: Page, person: Person): Promise<void> => {
  await person.press("Whole page");
  const chooser = page.waitForEvent("filechooser");
  await person.press("Add files");
  const csv = {
    name: "measures.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("place,kg\nHarbor,2.1\nMill,2.4\n"),
  };
  const png = { name: "orders.png", mimeType: "image/png", buffer: await page.screenshot() };
  await (await chooser).setFiles([png, csv]);
  await person.seesKey("Open measures.csv");
  await shoot(page, "field-with-files");
  await person.press("Open orders.png");
  await shoot(page, "file-picture");
  await person.press("Next file");
  await shoot(page, "file-text");
  await page.setViewportSize({ width: 390, height: 844 });
  await shoot(page, "390-file-text");
  await page.keyboard.press("Escape");
  await person.goToKey("Comment");
  await person.write("See these");
  await person.seesNoLonger("Saving file");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
};
const shootZones = async (
  page: Page,
  person: Person,
  ask: (request: { word: "set"; scope: "user"; name: string; value: unknown }) => Promise<unknown>,
): Promise<void> => {
  for (const place of ["left", "bottom"] as const) {
    await ask({ word: "set", scope: "user", name: "windows.panel", value: { place } });
    await page.waitForTimeout(500);
    await shoot(page, `zones-${place}-list`);
    await person.press("1");
    await page.waitForTimeout(500);
    await shoot(page, `zones-${place}`);
    await page.keyboard.press("Escape");
  }
  await person.press("Fold Files");
  await person.press("Fold Comments");
  await shoot(page, "zones-bottom-folded");
  await person.press("Unfold Comments");
  await person.press("Unfold Files");
  await ask({
    word: "set",
    scope: "user",
    name: "windows.panel",
    value: { place: "bottom-right" },
  });
  await page.waitForTimeout(500);
};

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
  await person.press("Other shapes");
  await shoot(page, "shapes");
  await page.keyboard.press("Escape");
  await person.press("1");
  await shoot(page, "1280-conversation");
  await person.press("Close");
  await person.press("4");
  await shoot(page, "1280-unsent");
  await person.press("Close");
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
    await person.press("1");
    await shoot(page, `${width}-conversation`);
    await person.press("Close");
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await shootFile(page, person);
  await page.setViewportSize({ width: 1280, height: 800 });
  await person.press("Fold");
  await shoot(page, "1280-folded");
  await person.press("Unfold");
  await person.press("Files");
  await shoot(page, "1280-files");
  await shootZones(page, person, ask);
  assert.equal((await ask({ word: "comments" })).comments.length, 3);
});

import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import type { Page } from "@melodic-software/browser-fixtures";

import { inBrowser, openPanel } from "../fixtures/open-example.ts";

interface Answer {
  readonly status: number;
  readonly contentType: string;
  readonly body: string;
}
interface Shelf {
  readonly page: Page;
  readonly sent: { readonly path: string; readonly preset: string }[];
  refusal?: Answer;
  answersAfter?: Promise<void>;
}

async function openShelf(t: TestContext): Promise<Shelf> {
  const page = await openPanel(t, { count: 2 });
  const shelf: Shelf = { page, sent: [] };
  await page.route("**/presets/*", async (route) => {
    const request = route.request();
    if (shelf.refusal) {
      await route.fulfill(shelf.refusal);
      return;
    }
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST") {
      assert.equal(request.headers()["content-type"], "application/json");
      shelf.sent.push({ path, preset: request.postData() ?? "" });
    }
    await shelf.answersAfter;
    const kept = shelf.sent
      .filter((one) => one.path === path)
      .map(({ preset }) => JSON.parse(preset));
    await route.fulfill({ json: kept });
  });
  return shelf;
}
const valueOne = (page: Page) => page.getByRole("slider", { name: "Value 1", exact: true });
async function turnTo(page: Page, digit: string): Promise<void> {
  await valueOne(page).focus();
  await page.keyboard.type(digit);
  await page.keyboard.press("Enter");
}
async function saveAs(page: Page, digit: string, name: string): Promise<void> {
  await turnTo(page, digit);
  await page.keyboard.press("Control+s");
  await page.getByLabel("Name of this preset").fill(name);
  await page.keyboard.press("Enter");
}

test("a preset is saved under a name, and comes back from the server", inBrowser, async (t) => {
  const { page, sent } = await openShelf(t);
  const [sheet, slotA] = [page.getByRole("dialog"), page.locator(".slot-a")];
  await saveAs(page, "8", "Gale");
  await sheet.waitFor({ state: "hidden" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.path, "/presets/Stapler");
  const { name, values } = JSON.parse(sent[0]?.preset ?? "{}");
  assert.deepEqual([name, values.subject, values.values["Value 1"].now], ["Gale", "Stapler", 8]);

  await page.keyboard.press("b");
  await turnTo(page, "3");
  await slotA.getByText("edited").waitFor();
  assert.equal(await slotA.locator(".slot-name").textContent(), "Gale");
  await page.getByRole("button", { name: "Put another preset in A" }).click();
  await page.getByRole("menuitem", { name: "Gale" }).click();
  await slotA.getByText("edited").waitFor({ state: "hidden" });
  assert.equal(await valueOne(page).getAttribute("aria-valuenow"), "8");
});

test("what could not be saved stays in the sheet, with the reason", inBrowser, async (t) => {
  const shelf = await openShelf(t);
  const { page, sent } = shelf;
  const sheet = page.getByRole("dialog");
  const name = page.getByLabel("Name of this preset");
  await turnTo(page, "8");
  await page.keyboard.press("Control+s");
  await name.fill("x".repeat(41));
  await sheet.getByText("Up to 40 characters fit in a name. This one has 41.").waitFor();
  assert.ok(await sheet.getByRole("button", { name: "Save" }).isDisabled());
  await name.fill("Gale");
  for (const [contentType, body, told] of [
    ["text/plain", "The shelf is full.", "Not saved. The shelf is full."],
    ["text/html", "<h1>500</h1>", "Not saved. The server cannot save."],
  ] as const) {
    shelf.refusal = { status: 500, contentType, body };
    await page.keyboard.press("Enter");
    await sheet.getByText(told).waitFor();
    assert.equal(await name.inputValue(), "Gale");
  }
  assert.equal(sent.length, 0);
  delete shelf.refusal;
  await page.keyboard.press("Enter");
  await sheet.waitFor({ state: "hidden" });
  assert.equal(sent.length, 1);
});

test(
  "presets that cannot be read are told, and the start is still offered",
  inBrowser,
  async (t) => {
    const shelf = await openShelf(t);
    const { page } = shelf;
    shelf.refusal = { status: 200, contentType: "text/html", body: "<h1>Welcome</h1>" };
    await page.keyboard.press("b");
    await turnTo(page, "8");
    await page.getByRole("button", { name: "Put another preset in A" }).click();
    await page.getByRole("menuitem", { name: "The saved presets could not be read" }).waitFor();
    await page.getByRole("menuitem", { name: "Start" }).click();
    await page.locator(".slot-a").getByText("edited").waitFor({ state: "hidden" });
    assert.equal(await valueOne(page).getAttribute("aria-valuenow"), "5");
  },
);

test("A value changed while a slow server saved could not be saved.", inBrowser, async (t) => {
  const shelf = await openShelf(t);
  const { page, sent } = shelf;
  const { promise, resolve } = Promise.withResolvers<void>();
  shelf.answersAfter = promise;
  await saveAs(page, "8", "Gale");
  await page.getByRole("dialog").getByText("Saving").waitFor();
  await page.keyboard.press("Escape");
  await turnTo(page, "3");
  await page.keyboard.press("b");
  resolve();
  const slotA = page.locator(".slot-a");
  await slotA.getByText("Gale").waitFor();
  await slotA.getByText("edited").waitFor();
  assert.equal(JSON.parse(sent[0]?.preset ?? "{}").values.values["Value 1"].now, 8);
  assert.ok(await page.getByRole("button", { name: "Save" }).isEnabled());
});

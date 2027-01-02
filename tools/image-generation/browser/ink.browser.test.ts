import assert from "node:assert/strict";
import { test } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import { fieldFaults, heldFaults } from "@melodic-software/browser-fixtures/forced-colors.ts";
import { fullFieldFaults } from "@melodic-software/browser-fixtures/full-field.ts";
import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { type RoundToJudge, verdicts } from "./review/messages.ts";

const ids = ["a", "b", "c", "d"];
const pictures = ids.map((id) => ({ id, shape: 1.5 }));
const subject = { subject: "Orchard", number: 1, kind: "place", kindInWords: "Place" };
const judged = ids.map((mark, at) => ({ mark, shape: 1.5, note: "", verdict: verdicts[at] }));
const round = {
  ...subject,
  name: "orchard",
  words: "",
  missing: 0,
  remark: "",
  pictures: judged,
} satisfies RoundToJudge;
const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#4d7ea8"/></svg>`;
const pages = {
  ranking: {
    answers: {
      "/visits": {
        visit: "one",
        sets: [{ pictures, at: 0, answer: { presses: [], ending: null } }],
      },
    },
    keys: ["1", "2"],
  },
  review: { answers: { "/rounds": { rounds: [round] } }, keys: ["2", "1"] },
};

async function answerAs(page: Page, answers: Readonly<Record<string, unknown>>): Promise<void> {
  await page.route(/\/(?:visits|rankings|rounds|picks\/.*)$/, (route) =>
    route.fulfill({ json: answers[new URL(route.request().url()).pathname] ?? {} }),
  );
  await page.route(/\/pictures\//, (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: drawing }),
  );
}

async function lookOf(key: ReturnType<Page["locator"]>): Promise<string> {
  await key.page().waitForTimeout(300);
  return await key.evaluate((one) => {
    const { backgroundColor, color } = getComputedStyle(one);
    return `${color} on ${backgroundColor}`;
  });
}

for (const [name, { answers, keys }] of Object.entries(pages)) {
  const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}/${name}`);
  test(`Words on a held key of the ${name} went.`, inBrowser, async (t) => {
    const page = await openPage(t, { width: 1280, height: 720, page: "page.css" });
    await answerAs(page, answers);
    await page.goto(new URL("/", page.url()).href);
    await page.getByRole("button").first().waitFor();
    if (name === "review") {
      assert.deepEqual(await fullFieldFaults(page), []);
      assert.deepEqual(await fieldFaults(page), []);
    }
    await page.keyboard.press(keys[0] ?? "");
    await page.locator('button[aria-pressed="true"]').first().waitFor();
    assert.deepEqual(await heldFaults(page), []);
  });
  if (name === "review") {
    test("A chosen verdict lost its color under the mouse.", inBrowser, async (t) => {
      const page = await openPage(t, { width: 1280, height: 720, page: "page.css" });
      await answerAs(page, answers);
      await page.goto(new URL("/", page.url()).href);
      await page.getByRole("button").first().waitFor();
      for (const [at, verdict] of verdicts.entries()) {
        await page.mouse.move(1, 1);
        await page.keyboard.press(`${at + 1}`);
        const key = page.locator(`.verdict.${verdict}[aria-pressed="true"]`);
        await key.waitFor();
        const before = await lookOf(key);
        await key.hover();
        assert.equal(await lookOf(key), before, verdict);
      }
    });
    test("A rejected picture kept its colors in forced colors.", inBrowser, async (t) => {
      const page = await openPage(t, { width: 1280, height: 720, page: "page.css" });
      await answerAs(page, answers);
      await page.goto(new URL("/", page.url()).href);
      await page.emulateMedia({ forcedColors: "active" });
      const looks = new Set<string>();
      for (const [at, verdict] of verdicts.entries()) {
        await page.keyboard.press(`${at + 1}`);
        const key = page.locator(`.verdict.${verdict}[aria-pressed="true"]`);
        await key.waitFor();
        looks.add(await lookOf(key));
      }
      assert.equal(looks.size, 1, [...looks].join());
    });
  } else {
    test("A ranked number lost the color of its place under the mouse.", inBrowser, async (t) => {
      const page = await openPage(t, { width: 1280, height: 720, page: "page.css" });
      await answerAs(page, answers);
      await page.goto(new URL("/", page.url()).href);
      await page.getByRole("button").first().waitFor();
      await page.mouse.move(1, 1);
      await page.keyboard.press("1");
      const number = page.locator(".ranked .button.number").first();
      await number.waitFor();
      const before = await lookOf(number);
      await number.hover();
      assert.equal(await lookOf(number), before);
    });
  }
  for (const scale of [1, 1.25, 1.5, 2]) {
    test(`letters of the ${name} stand in the middle at ${scale}`, inBrowser, async (t) => {
      const page = await openPage(t, { width: 1280, height: 720, page: "page.css", scale });
      await answerAs(page, answers);
      await page.goto(new URL("/", page.url()).href);
      await page.getByRole("button").first().waitFor();
      const seen = (): Promise<string> => page.locator("body").ariaSnapshot();
      for (const key of ["", ...keys]) {
        if (key) {
          const before = await seen();
          await page.keyboard.press(key);
          const end = Date.now() + 10_000;
          while ((await seen()) === before) {
            assert.ok(Date.now() < end, `"${key}" changed nothing on the ${name}`);
            await page.waitForTimeout(20);
          }
        }
        await page.waitForTimeout(300);
        for (const colorScheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme });
          assert.deepEqual(await offMiddle(page), [], `after "${key}", ${colorScheme}`);
        }
      }
    });
  }
}

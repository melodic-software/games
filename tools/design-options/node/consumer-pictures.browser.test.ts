import assert from "node:assert/strict";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";
import type { Page } from "playwright-core";
import { searchForWorkspaceRoot } from "vite";

import { openRoundPage } from "./fixtures/open-round.ts";

const repository = searchForWorkspaceRoot(import.meta.dirname);
const size = { width: 1280, height: 720 };
const patience = { timeout: 120_000 };

async function shoot(page: Page, name: string): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.waitForTimeout(400);
    const text = (await page.screenshot()).toString("base64");
    const parts = text.match(/.{1,20000}/g) ?? [];
    for (const [at, part] of parts.entries()) {
      process.stdout.write(`PICTURE ${name}-${colorScheme} ${at + 1}/${parts.length} ${part}\n`);
    }
  }
}

const examples = [
  ["design-system", "libraries/design-system/browser", "examples/"],
  ["tuning-panel", "libraries/tuning-panel/browser", "examples/"],
  ["tuning-panel-changes", "libraries/tuning-panel/browser", "examples/changes.html"],
  ["image-comparison", "libraries/image-comparison/browser", "examples/"],
  ["message-composer", "libraries/message-composer/browser", "examples/"],
] as const;
for (const [name, folder, address] of examples) {
  const screen = await onScreen(join(repository, folder));
  test(`picture of ${name}`, patience, async (t) => {
    const page = await screen.openPage(t, { ...size, page: address });
    await page.waitForTimeout(1500);
    await shoot(page, name);
    if (name === "tuning-panel") {
      await page.keyboard.press("v");
      await page.waitForTimeout(600);
      await shoot(page, "tuning-panel-open");
      await page.emulateMedia({ forcedColors: "active" });
      await shoot(page, "tuning-panel-forced");
    }
    assert.ok(page.url());
  });
}

const colors = ["#b5533c", "#4d7ea8", "#7a9e5f", "#d9b44a"];
const ids = ["a", "b", "c", "d"];
async function openPretended(
  t: TestContext,
  openPage: Awaited<ReturnType<typeof onScreen>>["openPage"],
  answers: Readonly<Record<string, unknown>>,
): Promise<Page> {
  const page = await openPage(t, { ...size, page: "page.css" });
  await page.route(/\/(?:visits|rankings|finish|result|rounds|picks\/.*)$/, (route) => {
    const { pathname } = new URL(route.request().url());
    return route.fulfill({ json: answers[pathname] ?? {} });
  });
  await page.route(/\/pictures\//, (route) => {
    const fill = colors[ids.indexOf(new URL(route.request().url()).pathname.slice(-1))];
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${fill}"/></svg>`;
    return route.fulfill({ contentType: "image/svg+xml", body });
  });
  await page.goto(new URL("/", page.url()).href);
  await page.waitForTimeout(1500);
  return page;
}

const ranking = await onScreen(join(repository, "tools/image-generation/browser/ranking"));
test("picture of ranking", patience, async (t) => {
  const pictures = ids.map((id) => ({ id, shape: 1.5 }));
  const answer = { presses: [], ending: null };
  const maker = (name: string, places: number[], favorites: number, refused = 0) => ({
    maker: name,
    shown: 1,
    alone: 0,
    places,
    refused,
    favorites,
  });
  const page = await openPretended(t, ranking.openPage, {
    "/visits": { visit: "one", sets: [{ pictures, answer, at: 0 }] },
    "/result": {
      sets: [
        {
          name: "orchard",
          state: "done",
          pictures: ids.map((id, at) => ({
            id,
            maker: `Maker ${id}`,
            place: (at + 1) % 4,
            favorite: at === 0,
          })),
        },
      ],
      makers: [
        maker("Maker a", [1, 0, 0, 0], 1),
        maker("Maker b", [0, 1, 0, 0], 0),
        maker("Maker c", [0, 0, 1, 0], 0),
        maker("Maker d", [0, 0, 0, 0], 0, 1),
      ],
    },
  });
  await shoot(page, "ranking-start");
  await page.keyboard.press("1");
  await page.keyboard.press("2");
  await page.waitForTimeout(600);
  await shoot(page, "ranking-places");
  await page.keyboard.press("x");
  await page.waitForTimeout(1200);
  await shoot(page, "ranking-result");
  assert.ok(page.url());
});

const review = await onScreen(join(repository, "tools/image-generation/browser/review"));
test("picture of review", patience, async (t) => {
  const subject = { subject: "Orchard", number: 1, kind: "place", kindInWords: "Place" };
  const verdicts = ["best", "usable", "no", undefined];
  const shown = ids.map((mark, at) => ({ mark, shape: 1.5, note: "", verdict: verdicts[at] }));
  const named = shown.map((one) => ({
    ...one,
    verdict: one.verdict ?? "no",
    maker: `Maker ${one.mark}`,
  }));
  const page = await openPretended(t, review.openPage, {
    "/rounds": {
      rounds: [
        {
          ...subject,
          name: "orchard",
          words: "An orchard in spring",
          missing: 0,
          remark: "",
          pictures: shown,
        },
        {
          ...subject,
          name: "orchard-2",
          number: 2,
          words: "",
          missing: 0,
          remark: "",
          pictures: shown,
        },
      ],
    },
    "/result": [{ ...subject, remark: "The first is calm.", pictures: named }],
  });
  await shoot(page, "review-picking");
  for (const key of ["1", "2", "3"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(400);
    await shoot(page, `review-picture-${key}`);
  }
  assert.ok(page.url());
});

test("picture of a design round", patience, async (t) => {
  const { page } = await openRoundPage(t);
  await shoot(page, "round-overview");
  await page.keyboard.press("2");
  await page.waitForTimeout(600);
  await shoot(page, "round-question");
  await page.keyboard.press("PageDown");
  await page.keyboard.press("2");
  await page.waitForTimeout(600);
  await shoot(page, "round-answer");
  await page.keyboard.press("?");
  await page.waitForTimeout(300);
  await shoot(page, "round-keys");
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await page.waitForTimeout(600);
  await shoot(page, "round-result");
  assert.ok(page.url());
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import { screenFeedback } from "@melodic-software/screen-feedback/http-handler.ts";

import { askedAbout } from "../core/review.ts";
import { coveredSpots } from "./fixtures/covered-spots.ts";
import { makeFolders } from "./fixtures/two-folders.ts";
import { serveReview } from "./serve-review.ts";

const { inBrowser, openPage } = await onScreen(import.meta.dirname);
const feedbackCommand = fileURLToPath(
  new URL(
    "../commands/screen-feedback.ts",
    import.meta.resolve("@melodic-software/screen-feedback/http-handler.ts"),
  ),
);
const area = { x: 930, y: 170, width: 60, height: 60 };
const smallWindow = { width: 1280, height: 720 };

async function openReview(
  cleanUp: AsyncDisposableStack,
  { width, height } = smallWindow,
  { isCompared = true, hasArea = false } = {},
) {
  const { folder, before, after, size } = makeFolders(cleanUp);
  process.env["XDG_STATE_HOME"] = join(folder, "state");
  process.env["XDG_CONFIG_HOME"] = join(folder, "config");
  const { server } = await serveReview({
    before: isCompared ? before : undefined,
    after,
    title: "Door with a bell",
    captions: [
      {
        picture: "door",
        title: "Front door",
        words: "The bell is brass.",
        ...(hasArea && { area }),
      },
    ],
    port: 0,
    feedback: screenFeedback(folder),
  });
  cleanUp.use(server);
  cleanUp.defer(
    () =>
      void execFileSync(process.execPath, [feedbackCommand, "close"], {
        cwd: folder,
        stdio: "ignore",
      }),
  );
  const ends = { after: (tidy: () => Promise<void>): void => cleanUp.defer(tidy) };
  const page = await openPage(ends, { width, height, page: server.address });
  await showsPair(page, "Front door", isCompared ? 2 : 1);
  await page.waitForFunction(
    ({ width, height }) => {
      const corner = document.elementFromPoint(width - 40, height - 40);
      return corner?.closest("[data-screen-feedback]");
    },
    { width, height },
  );
  return { page, size };
}
async function showsPair(page: Page, title: string, count: number): Promise<void> {
  await page.getByRole("heading", { name: title }).waitFor();
  await page.waitForFunction(
    (wanted) => document.querySelectorAll(".pane:not([data-loading]) img").length === wanted,
    count,
  );
}
const boxes = (page: Page, place: string): Promise<DOMRect[]> =>
  page
    .locator(place)
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
async function reaches(page: Page, width: number): Promise<void> {
  await page.waitForFunction((wanted) => {
    const all = [...document.querySelectorAll(".pane img")];
    return all.every((one) => Math.abs(one.getBoundingClientRect().width - wanted) < 1);
  }, width);
}

test(
  "both pictures are whole and alike, and a click shows both dot for dot",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, size } = await openReview(cleanUp);
    const [before, after] = await boxes(page, ".pane img");
    assert.ok(before && after);
    assert.deepEqual([before.width, before.top], [after.width, after.top]);
    assert.ok(before.left >= 0 && after.right <= smallWindow.width, "both are whole");
    await page.mouse.click(before.left + before.width * 0.75, before.top + before.height * 0.25);
    await reaches(page, size.width);
    const near = await boxes(page, ".pane img");
    for (const { left, top, height } of near) {
      assert.deepEqual(
        [height, Number.isInteger(left), Number.isInteger(top)],
        [size.height, true, true],
      );
    }
    await page.mouse.click(before.left + 50, before.top + 50);
    await reaches(page, before.width);
  },
);

test(
  "a change opens where it is, and everything moves both pictures alike",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, size } = await openReview(cleanUp, smallWindow, { hasArea: true });
    const isAtChange = (): Promise<unknown> =>
      page.waitForFunction(
        ({ spot, wide }) =>
          [...document.querySelectorAll(".pane")].every((pane) => {
            const [frame, picture] = [pane, pane.querySelector("img")].map(
              (one) => one?.getBoundingClientRect() ?? new DOMRect(),
            );
            if (!(frame && picture)) {
              return false;
            }
            const scale = picture.width / wide;
            const [left, top] = [picture.left + spot.x * scale, picture.top + spot.y * scale];
            return (
              scale > 2 &&
              left >= frame.left &&
              top >= frame.top &&
              left + spot.width * scale <= frame.right &&
              top + spot.height * scale <= frame.bottom
            );
          }),
        { spot: area, wide: size.width },
      );
    await isAtChange();
    await page.keyboard.press("0");
    await page.waitForFunction(
      (wide) => (document.querySelector(".pane img")?.getBoundingClientRect().width ?? 0) < wide,
      size.width,
    );
    await page.waitForTimeout(500);
    const [whole] = await boxes(page, ".pane img");
    await page.locator(".pane").first().hover();
    await page.mouse.wheel(0, -200);
    const offsets = async (): Promise<number[][]> => {
      const [panes, images] = [await boxes(page, ".pane"), await boxes(page, ".pane img")];
      return images.map(({ left, top, width }, at) => [
        Math.round(left - (panes[at]?.left ?? 0)),
        Math.round(top),
        Math.round(width),
      ]);
    };
    const [one, other] = await offsets();
    assert.ok((one?.[2] ?? 0) > (whole?.width ?? 0));
    assert.deepEqual(one, other);
    await page.keyboard.press("g");
    await isAtChange();
    await page.keyboard.press("0");
    await reaches(page, whole?.width ?? 0);
  },
);

test("one key switches between before and after in the same place", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, size } = await openReview(cleanUp);
  const seen = async () => {
    const [box, ...others] = await boxes(page, ".pane img");
    const source = await page.locator(".pane img").first().getAttribute("src");
    return { source, count: others.length + 1, place: [box?.left, box?.top, box?.width] };
  };
  await page.keyboard.press("1");
  await reaches(page, size.width);
  await page.keyboard.press("t");
  await showsPair(page, "Front door", 1);
  await reaches(page, size.width);
  const after = await seen();
  await page.keyboard.press("t");
  await page.waitForFunction(() =>
    document.querySelector(".pane img")?.getAttribute("src")?.includes("before"),
  );
  const before = await seen();
  assert.deepEqual(
    [after.source, before.source],
    ["pictures/after/door.svg", "pictures/before/door.svg"],
  );
  assert.deepEqual([before.count, before.place], [1, after.place]);
  await page.keyboard.press("s");
  await showsPair(page, "Front door", 2);
  await reaches(page, size.width);
});

test(
  "the colors of the computer choose the picture, and a new one stands alone",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page } = await openReview(cleanUp);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByRole("button", { name: "Next" }).click();
    await showsPair(page, "lamp", 2);
    const sources = (): Promise<(string | null)[]> =>
      page.locator(".pane img").evaluateAll((all) => all.map((one) => one.getAttribute("src")));
    assert.match(String(await sources()), /dark-lamp.*dark-lamp/);
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(() =>
      document.querySelector(".pane img")?.getAttribute("src")?.includes("light-lamp"),
    );
    await page.keyboard.press("ArrowRight");
    await showsPair(page, "window", 1);
    await page.getByRole("heading", { name: "There is no picture from before." }).waitFor();
  },
);

test(
  "a picture that fills the window does not change the colors of the feedback tool",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, size } = await openReview(cleanUp);
    const paint = (): Promise<string> =>
      page
        .locator("[data-screen-feedback]")
        .first()
        .evaluate((tool) => getComputedStyle(tool).getPropertyValue("--paint"));
    const before = await paint();
    assert.notEqual(before, "");
    await page.keyboard.press("1");
    await reaches(page, size.width);
    await page.waitForTimeout(500);
    assert.equal(await paint(), before);
  },
);

test("the page starts with the change that is already asked about", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page } = await openReview(cleanUp);
  await page.route("**/review", async (route) => {
    await page.evaluate((name) => document.documentElement.setAttribute(name, "2"), askedAbout);
    await route.continue();
  });
  await page.reload();
  await showsPair(page, "lamp", 2);
  assert.equal(new URL(page.url()).hash, "#/lamp");
});

test("pictures without any from before are not called new", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page } = await openReview(cleanUp, smallWindow, { isCompared: false });
  assert.equal(await page.getByRole("heading").count(), 1);
  assert.equal(await page.getByText("1 of 4").count(), 1);
});

for (const view of [smallWindow, { width: 1920, height: 1000 }, { width: 800, height: 900 }]) {
  const size = `${view.width}x${view.height}`;
  test(
    `the feedback tool stands on the page and covers no picture, ${size}`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page } = await openReview(cleanUp, view);
      assert.deepEqual(await coveredSpots(page), [0, 0]);
    },
  );
}

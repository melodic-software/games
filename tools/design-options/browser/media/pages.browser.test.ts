import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import type { Frame, Page } from "playwright-core";

import {
  boxesOf,
  inBrowser,
  openPage,
  openRoundPage,
  press,
  viewOf,
} from "../../node/fixtures/open-round.ts";
import {
  harborPage,
  roundOfPages,
  thiefPage,
  waysToLeave,
} from "../../node/fixtures/small-pages.ts";
import { smallRound, withGame } from "../../node/fixtures/small-round.ts";
import { freePort, openPracticeRound } from "../../node/fixtures/temporary-round.ts";

const usualWindow = 1280;

async function openOther(t: TestContext) {
  const came: string[] = [];
  const server = createServer(({ method, url }, response) => {
    came.push(`${method} ${url}`);
    response.setHeader("access-control-allow-origin", "*").end("harbor");
  });
  server.on("connection", () => came.push("a connection"));
  server.on("upgrade", ({ url }, socket) => {
    came.push(`socket ${url}`);
    socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, came };
}

async function openPages(t: TestContext, more: object = {}) {
  let page: Page | undefined;
  t.after(() => page?.close());
  const other = await openOther(t);
  const port = String(await freePort());
  const tool = `http://127.0.0.1:${port}/`;
  const round = openPracticeRound(roundOfPages(more));
  round.put(join(round.folder, "pages/harbor.html"), harborPage);
  round.put(join(round.folder, "pages/thief.html"), thiefPage({ tool, other: other.address }));
  await round.start("--port", port);
  page = await openPage(t, tool);
  const answered: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("stolen")) {
      answered.push(`${response.status()} ${new URL(response.url()).pathname}`);
    }
  });
  return { page, round, tool, other, answered };
}

const enlargedFrame = async (page: Page): Promise<Frame> => {
  const frame = await (await page.waitForSelector(".enlarged iframe")).contentFrame();
  assert.ok(frame);
  return frame;
};
const triedIn = async (frame: Frame): Promise<string | null> => {
  await frame.getByRole("heading", { name: "Tried everything" }).waitFor();
  return frame.locator("#got").textContent();
};
// Playwright looks into a frame with a user gesture, and with that a page may take the focus:
// https://github.com/microsoft/playwright/blob/main/packages/playwright-core/src/server/chromium/crExecutionContext.ts
const listenToSmall = (page: Page): Promise<void> =>
  page.evaluate(() => {
    addEventListener("message", ({ data }) => {
      if (data?.tried) {
        document.documentElement.dataset["tried"] = data.tried.join(", ");
      }
    });
  });
const holdsFocus = (page: Page): Promise<string | undefined> =>
  page.evaluate(
    () => document.querySelector("[data-screen]")?.shadowRoot?.activeElement?.textContent ?? "",
  );

const inTime = { ...inBrowser, timeout: 60_000 };

test(
  "A page that somebody wrote reached the tool or the network from its frame.",
  inTime,
  async (t) => {
    const { page, round, other, answered } = await openPages(t, withGame);
    await listenToSmall(page);
    await page.keyboard.press("a");
    const small = page.locator(".beside .small-page iframe");
    assert.deepEqual(
      await small.evaluateAll((frames) => frames.map((one) => one.getAttribute("sandbox"))),
      ["allow-scripts", "allow-scripts"],
    );
    const harbor = page.frameLocator(".beside .tile:first-child iframe");
    await harbor.getByText(`Harbor at ${usualWindow}`).waitFor({ state: "attached" });
    const told = page.locator("html[data-tried]");
    await told.waitFor({ state: "attached" });
    assert.equal(await told.getAttribute("data-tried"), "");
    assert.equal(await viewOf(page), "beside", "no message of a page is heard");

    await page.keyboard.press("2");
    for (const way of waysToLeave) {
      await page.keyboard.press("e");
      const frame = await enlargedFrame(page);
      await triedIn(frame);
      const hasLeft = page.waitForEvent("framenavigated", (one) => one === frame);
      await frame.getByRole("button", { name: `Leave: ${way}` }).click();
      await hasLeft;
      await page.getByRole("button", { name: "Back" }).click();
    }
    assert.deepEqual(other.came, []);
    assert.deepEqual(
      answered.filter((one) => one !== "403 /shows/0"),
      [],
    );
    await page.keyboard.press("y");
    await round.saved("page/thief", ({ verdict }) => verdict === "yes");
  },
);

test(
  "A page reached the network once its address was opened in a window of its own.",
  inTime,
  async (t) => {
    const { page, round, tool, other, answered } = await openPages(t);
    for (const way of waysToLeave) {
      await page.goto(`${tool}shows/1`);
      const frame = page.frames().find((one) => one.parentFrame());
      assert.ok(frame);
      assert.equal(await triedIn(frame), "");
      const hasLeft = page.waitForEvent("framenavigated", (one) => one === frame);
      await frame.getByRole("button", { name: `Leave: ${way}` }).click();
      await hasLeft;
      assert.equal(page.url(), `${tool}shows/1`);
    }
    assert.deepEqual(other.came, []);
    assert.deepEqual(
      answered.filter((one) => one !== "403 /shows/0"),
      [],
    );
    assert.equal(round.answer(), undefined);
  },
);

test("A page side by side took a click, a key or the focus.", inTime, async (t) => {
  const { page } = await openPages(t);
  await page.keyboard.press("a");
  const [harbor, thief] = await boxesOf(page, ".beside .small-page");
  assert.ok(harbor && thief);
  const frame = await page.locator(".beside .small-page iframe").last().boundingBox();
  assert.ok(Math.abs((frame?.width ?? 0) - (thief.right - thief.left)) < 1, "it fills its place");
  await page.waitForTimeout(300);
  assert.equal(await holdsFocus(page), await page.locator(".beside").textContent());
  const held: (string | undefined)[] = [];
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press("Tab");
    held.push(
      await page.evaluate(
        () => document.querySelector("[data-screen]")?.shadowRoot?.activeElement?.tagName,
      ),
    );
  }
  assert.ok(held.includes("BUTTON") && !held.includes("IFRAME"), held.join(", "));
  await page.mouse.click((thief.left + thief.right) / 2, (thief.top + thief.bottom) / 2);
  await page.getByRole("heading", { name: "Thief" }).waitFor();
  await page.keyboard.press("1");
  await page.getByRole("heading", { name: "Harbor" }).waitFor();
  assert.equal(await page.locator(".pin").count(), 0);
  await page.getByText("Press the page to enlarge it.").waitFor();
});

test("There was no way back from a page that had the keys.", inTime, async (t) => {
  const { page, round } = await openPages(t);
  await page.keyboard.press("1");
  await page.locator(".cell-1 .page-view").click();
  const frame = await enlargedFrame(page);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const box = await page.locator(".enlarged iframe").boundingBox();
  assert.ok(box && box.width === width && box.height > height * 0.9, JSON.stringify(box));
  await frame.getByRole("button", { name: "Ring the bell" }).click();
  await frame.getByText("Rang 1").waitFor();
  await page.mouse.wheel(0, 5000);
  await frame.waitForFunction(() => scrollY > 0);
  await frame.getByLabel("Ship").click();
  await page.keyboard.type("yes");
  assert.equal(await frame.getByLabel("Ship").inputValue(), "yes");

  const back = page.getByRole("button", { name: "Back" });
  await page.getByText("The page has your keys now.").waitFor();
  await back.getByText("Esc").waitFor({ state: "hidden" });
  await back.click();
  await page.locator(".enlarged").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".enlarged iframe").count(), 0);
  await page.keyboard.press("u");
  await round.saved("page/harbor", ({ verdict }) => verdict === "almost");

  const enlarge = page.getByRole("button", { name: "Enlarge" });
  await enlarge.focus();
  await page.keyboard.press("Enter");
  await (await enlargedFrame(page)).getByRole("button", { name: "Ring the bell" }).focus();
  await page.keyboard.press("Shift+Tab");
  await back.getByText("Esc").waitFor();
  await page.keyboard.press("Enter");
  await page.locator(".enlarged").waitFor({ state: "hidden" });
  assert.match((await holdsFocus(page)) ?? "", /^Enlarge/);

  await press(page, "e Escape");
  await page.locator(".enlarged").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".enlarged iframe").count(), 0);
  await page.keyboard.press("y");
  await round.saved("page/harbor", ({ verdict, spots }) => verdict === "yes" && !spots.length);
});

test("In a narrow window, one option had no room for its answer.", inTime, async (t) => {
  const { page: ofPages } = await openPages(t);
  const { page: ofPictures } = await openRoundPage(t, smallRound());
  await ofPictures.getByRole("button", { name: "2. Which frog?" }).click();
  for (const page of [ofPages, ofPictures]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press("1");
    const [cell] = await boxesOf(page, ".cell");
    const parts = await boxesOf(page, ".answer, .answer .cap, .answer .field, .under-picture *");
    assert.ok(cell && cell.right - cell.left > 340, JSON.stringify(cell));
    assert.ok(parts.length > 6);
    assert.deepEqual(
      parts.filter(({ left, right }) => left < 0 || right > 390),
      [],
    );
  }
});

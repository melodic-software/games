import assert from "node:assert/strict";
import { test } from "node:test";

import { drivenAt } from "./fixtures/acceptance.ts";

test("a page that changes its address by itself", { timeout: 400_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "one-page-app", "/acceptance/views");
  const { page, person, step, press, on, hit, write, note } = run;
  const numbers = async (): Promise<void> =>
    note(
      `At ${new URL(page.url()).pathname} there are the numbers: ${(await person.numbers()).join()}`,
    );
  const comment = async (selector: string, words: string): Promise<void> => {
    await press("Point");
    await person.mayMark();
    await hit(await on(selector));
    await person.sees("Add");
    await write(words);
    await press("Add");
    await person.seesNoLonger("Send now");
  };
  await step("two comments on the first view", async () => {
    await comment("#title", "Name the house");
    await comment("#fern", "Needs water");
    await numbers();
  });
  await step("on the second view", async () => {
    await page.click("#go-tools");
    await numbers();
  });
  await step("a comment on the second view", async () => {
    await comment("#hose", "It is too short");
    await numbers();
  });
  await step("writing while the address changes", async () => {
    await press("Point");
    await person.mayMark();
    await hit(await on("#title"));
    await person.sees("Add");
    await write("Half a thou");
    await page.evaluate(() => {
      history.back();
    });
    await page.waitForTimeout(600);
    await write("ght");
    await numbers();
  });
  await step("sent from the first view", async () => {
    await page.keyboard.press("Control+Enter");
    await press("Send all");
    const heard = await run.hears();
    note(`The agent heard: ${JSON.stringify(heard).slice(0, 1800)}`);
  });
  await step("show the place on the other view", async () => {
    await person.look((root) =>
      [...root.querySelectorAll<HTMLElement>('[aria-label="Show the place of comment 1"]')]
        .at(-1)
        ?.click(),
    );
    await page.waitForTimeout(800);
    note(`After showing the place the page is at ${await page.evaluate(() => location.pathname)}`);
  });
  await step("all comments", async () => {
    await press("All");
    note(
      `Comments for the agent: ${JSON.stringify(await run.ask({ word: "comments" } as never)).slice(0, 1800)}`,
    );
  });
  await step("back on the second view", async () => {
    await page.evaluate(() => {
      history.forward();
    });
    await page.waitForTimeout(500);
    await numbers();
  });
  assert.deepEqual(run.failed(), []);
});

test("a page in a frame", { timeout: 400_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "frame", "/acceptance/framed");
  const { page, person, step, press, write, draw, hit, note } = run;
  const inFrame = async (selector: string) => {
    const box = await page.frameLocator("#draft").locator(selector).boundingBox();
    if (!box) {
      throw new Error(`${selector} is not there.`);
    }
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await step("pointed into the frame", async () => {
    await press("Point");
    await person.mayMark();
    await hit(await inFrame("#new"));
    await person.sees("Add");
    await write("Wider");
  });
  await step("rectangle in the frame", async () => {
    await press("Add");
    const at = await inFrame("#title");
    await draw("Rectangle", { x: at.x - 90, y: at.y - 20 }, { x: at.x + 60, y: at.y + 20 });
    await write("The title");
  });
  await step("the frame is scrolled", async () => {
    await press("Add");
    const at = await inFrame("#title");
    await page.keyboard.press("Escape");
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 160);
  });
  await step("the frame is scrolled far", async () => {
    await page.mouse.wheel(0, 900);
  });
  await step("show the place in the frame", () => press("Show the place of comment 1"));
  await step("sent from the frame", async () => {
    await press("Send all");
    note(`The agent heard: ${JSON.stringify(await run.hears()).slice(0, 2400)}`);
  });
  await step("keys of the page still work in the frame", async () => {
    await page.frameLocator("#draft").locator("#help").click();
    note(`After Help: ${await page.frameLocator("#draft").locator("#about").innerText()}`);
  });
  assert.deepEqual(run.failed(), []);
});

test("a page that is one canvas", { timeout: 400_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "canvas", "/acceptance/canvas", { colorScheme: "dark" });
  const { page, person, step, press, write, draw, hit, note } = run;
  const heard = async (when: string): Promise<void> =>
    note(
      `The page heard ${when}: ${await page.evaluate(() => (Reflect.get(globalThis, "heard") as string[]).splice(0).join(", "))}`,
    );
  await step("start", () => person.sees("Offline"));
  await step("pointed at the canvas", async () => {
    await press("Point");
    await person.mayMark();
    await hit({ x: 60, y: 30 });
    await person.sees("Add");
    await write("Show the limit too");
    await heard("while writing");
  });
  await step("drawn on the canvas", async () => {
    await press("Add");
    await draw("Ellipse", { x: 200, y: 200 }, { x: 460, y: 330 });
    await write("It jumps here");
    await press("Add");
    await heard("while drawing");
  });
  await step("keys of the game", async () => {
    await page.keyboard.press("Escape");
    await hit({ x: 640, y: 640 });
    await page.keyboard.press("w");
    await page.keyboard.press("Space");
    await heard("while playing");
  });
  await step("another size of the window", () => page.setViewportSize({ width: 900, height: 600 }));
  await step("sent from the canvas", async () => {
    await press("Send all");
    note(`The agent heard: ${JSON.stringify(await run.hears()).slice(0, 2400)}`);
  });
  assert.deepEqual(run.failed(), []);
});

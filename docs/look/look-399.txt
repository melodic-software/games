import assert from "node:assert/strict";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { stageWith } from "./fixtures/stage.ts";

const isAfter = process.env["LOOK_SIDE"] === "after";
const folder = join(process.env["LOOK_PICTURES"] ?? "pictures", isAfter ? "after" : "before");
mkdirSync(folder, { recursive: true });
const schemes = ["dark", "light"] as const;
const darkPage = ":root { color-scheme: dark; background: #14181c; color: #e8eaed }";
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(folder, `${name}.png`) });
};

const withField =
  '<main style="padding: 16px; font: 16px sans-serif"><h1>Messages</h1><p>Meet me at the dock.</p></main><textarea id="field" aria-label="Message" placeholder="Write a message" style="position: fixed; box-sizing: border-box; left: 4%; width: 92%; bottom: 8px; height: 84px; padding: 12px; font: 16px sans-serif"></textarea>';

for (const colorScheme of schemes) {
  test(`a message field on a phone, ${colorScheme}`, { timeout: 90_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, withField, 390);
    const errors: string[] = [];
    page.on("pageerror", ({ message }) => errors.push(message));
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    if (colorScheme === "dark") {
      await page.addStyleTag({ content: darkPage });
    }
    await page.evaluate(() => {
      const field = document.querySelector("#field");
      Object.assign(globalThis, {
        screenFeedback: {
          onReady(feedback: { keepClear(box: DOMRect | undefined): void }) {
            feedback.keepClear(field?.getBoundingClientRect());
          },
        },
      });
    });
    await person.seesKey("Expand");
    await shoot(page, `${colorScheme}-phone-collapsed`);
    await person.press("Expand");
    await shoot(page, `${colorScheme}-phone-open`);
    assert.deepEqual(errors, []);
  });
}

test("3D graphics that the browser has emptied", { timeout: 90_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask } = await serveWithTool(cleanUp);
  const page = await (await newProfile("chromium", cleanUp)).newPage();
  await page.goto(`${url}next`);
  await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 400 });
    const words = Object.assign(document.createElement("h1"), { textContent: "A ship in 3D" });
    document.body.replaceChildren(words, canvas);
    const graphics = canvas.getContext("webgl2");
    graphics?.clearColor(0.1, 0.5, 0.4, 1);
    graphics?.clear(graphics.COLOR_BUFFER_BIT);
  });
  const person = await personAt(page);
  await shoot(page, "page-with-3d");
  await person.press("Point");
  await person.mark(300, 200);
  await person.write("Too bright");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  const { comment } = (await ask({ word: "comments", comment: "c1" })) as {
    comment: { screenshots: [{ unmarked: string }] };
  };
  copyFileSync(comment.screenshots[0].unmarked, join(folder, "screenshot-of-3d.png"));
  assert.ok(comment.screenshots.length > 0);
});

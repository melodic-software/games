import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { stageAt } from "./fixtures/callouts.ts";
import type { Person } from "./fixtures/person.ts";

const folder = process.env.LOOK_PICTURES ?? "pictures";
mkdirSync(folder, { recursive: true });

async function wear(page: Page, kind: string): Promise<void> {
  if (kind === "forced") {
    await page.emulateMedia({ forcedColors: "active" });
  }
  if (kind === "dark") {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addStyleTag({
      content: "html, body { background: #14181c !important; color: #e8ecf0 !important }",
    });
  }
}
const isFolded = (person: Person) =>
  person.look((root) => root.querySelector(".desk")?.hasAttribute("data-collapsed") ?? false);
async function unfold(person: Person) {
  if (await isFolded(person)) {
    await person.press("Expand");
  }
}
async function fold(person: Person) {
  if (!(await isFolded(person))) {
    await person.press("Collapse");
  }
}
async function send(page: Page, person: Person, words: string) {
  await person.press("Whole page");
  await person.write(words);
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Send now");
}
const long =
  "It has 36 px now, and 24 px of room on each side. I can make it as wide as the field above it, or keep its size and move it to the left edge. ";

for (const [room, size] of Object.entries({
  "1600": { width: 1600, height: 900 },
  "390": { width: 390, height: 844 },
  "320": { width: 320, height: 640 },
  zoom: { width: 640, height: 400 },
})) {
  for (const kind of ["light", "dark", "forced"]) {
    test(`${kind} ${room}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageAt(cleanUp, "/page", size);
      await wear(page, kind);
      const notShown: string[] = [];
      const step = async (name: string, act: () => Promise<unknown>) => {
        try {
          await act();
        } catch (error) {
          notShown.push(`${kind} ${room} ${name} ${String(error).slice(0, 300)}`);
        }
        await page.waitForTimeout(500);
        await page.screenshot({ path: join(folder, `${room}-${kind}-${name}.png`) });
      };
      const isWide = size.width > 480;
      await step("1-number", async () => {
        for (const words of ["Wider", "Calmer"]) {
          await send(page, person, words);
          for (const { id } of (await ask({ word: "listen" })).batches) {
            await ask({ word: "ack", batch: id });
          }
        }
        await ask({
          word: "reply",
          replies: [
            { comment: "c1", status: "question", text: long.repeat(4) },
            { comment: "c2", status: "done", text: "Done." },
          ],
        });
        await fold(person);
      });
      await step("2-conversation", async () => {
        await unfold(person);
        await person.press("1");
        await person.seesKey("Send now");
      });
      await step("3-writing", async () => {
        await person.write("As wide as the field, please");
      });
      if (!isWide) {
        await step("4-text-160", async () => {
          await ask({ word: "set", scope: "user", name: "textSize", value: 160 });
        });
        assert.deepEqual(notShown, []);
        return;
      }
      const open = (one: string) => person.click(`${one} .position-key`);
      await page.keyboard.press("Escape");
      await step("5-position-panel", () => open(".desk"));
      await step("6-position-files", async () => {
        await page.keyboard.press("Escape");
        await person.press("Files");
        await person.press("Detach Files");
        await page.waitForTimeout(500);
        await open(".files-window");
      });
      await step("7-position-conversation", async () => {
        await page.keyboard.press("Escape");
        await person.press("1");
        await person.press("Detach Conversation");
        await page.waitForTimeout(500);
        await open(".editor");
      });
      await step("8-tooltip", async () => {
        await page.keyboard.press("ArrowDown");
      });
      await step("9-position-160", async () => {
        await page.keyboard.press("Escape");
        await ask({ word: "set", scope: "user", name: "textSize", value: 160 });
        await page.waitForTimeout(500);
        await open(".desk");
      });
      assert.deepEqual(notShown, []);
    });
  }
}

import assert from "node:assert/strict";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { personAt } from "./fixtures/person.ts";
import { comment, openLoopFor } from "./fixtures/stage.ts";

const folder = process.env.LOOK_PICTURES ?? "pictures";
mkdirSync(folder, { recursive: true });
const rows = [
  "Colors from",
  "Accent color",
  "Panel",
  "Slider track",
  "Badge",
  "Target size",
  "Corner radius",
  "Panel corner radius",
  "Opacity",
];

for (const width of [1280, 390]) {
  test(`the words at ${width}`, { timeout: 240_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoopFor(width)(cleanUp);
    const page = await open("/next");
    await page.setViewportSize({ width, height: width < 480 ? 844 : 800 });
    await page.reload();
    await page.evaluate(() => {
      document.body.innerHTML = "<h1>Bays</h1><ul><li>Bay</li><li>Bay</li></ul>";
    });
    const person = await personAt(page);
    const notShown: string[] = [];
    const cut = (): Promise<string[]> =>
      person.look((root) =>
        [...root.querySelectorAll("*")]
          .filter(
            (one) => one.checkVisibility() && one.children.length === 0 && one.textContent?.trim(),
          )
          .filter(
            (one) =>
              one.scrollWidth > one.clientWidth + 1 &&
              getComputedStyle(one).overflowX !== "visible",
          )
          .map((one) => `${one.className}: ${one.textContent}`),
      );
    async function step(name: string, act: () => Promise<unknown>, rest = 400): Promise<void> {
      let trouble = "";
      try {
        await act();
      } catch (error) {
        notShown.push(name);
        trouble = ` NOT SHOWN ${String(error).slice(0, 200)}`;
      }
      await page.waitForTimeout(rest);
      await page.screenshot({ path: join(folder, `${width}-${name}.png`) });
      const shown = await person.look((root) =>
        [
          ...root.querySelectorAll(
            ".tooltip, [role=tooltip], .advice, .help, .value-help, [class*=help]",
          ),
        ]
          .filter((one) => one.checkVisibility())
          .map((one) => one.textContent?.trim())
          .filter(Boolean),
      );
      appendFileSync(
        join(folder, "words.txt"),
        `${width} ${name}:${trouble} ${JSON.stringify(shown)} cut: ${JSON.stringify(await cut())}\n`,
      );
    }
    async function hover(name: string): Promise<void> {
      await person.goToKey(name);
      const { x, y } = await person.look((root) => {
        const {
          left,
          top,
          width: wide,
          height,
        } = root.activeElement?.getBoundingClientRect() ?? new DOMRect();
        return { x: left + wide / 2, y: top + height / 2 };
      });
      await page.mouse.move(x - 2, y);
      await page.mouse.move(x, y);
    }
    await step("01-comment", async () => {
      await comment(page, person, "li >> nth=1");
      await person.press("Send all");
      await person.seesAllSent();
      const [{ id }] = (await ask({ word: "listen" })).batches;
      await ask({ word: "ack", batch: id });
      await ask({
        word: "reply",
        replies: [{ comment: "c1", status: "question", text: "How large?" }],
      });
    });
    await step("02-uncertain", async () => {
      await page.evaluate(() => {
        document.body.innerHTML = "<h1>Bays</h1><ul><li>Bay</li><li>Bay</li><li>Bay</li></ul>";
      });
      await person.sees("Its place is");
    });
    await step("03-mark-all-read", () => hover("Mark all as read"), 2000);
    await step("04-details", async () => {
      await person.press("1");
      await person.press("Technical details that go along");
    });
    await step(
      "05-others",
      async () => {
        await page.keyboard.press("Escape");
        await person.press("Files");
        await hover("Others");
      },
      2000,
    );
    await step(
      "06-shortcut",
      async () => {
        await person.press("Settings");
        await hover("Shortcut");
      },
      2000,
    );
    await step("07-themes", () => person.press("Themes"));
    await step("08-save-as", () => hover("Save as"), 2000);
    await step("09-customize", () => person.pressByKeyboard("Customize theme"));
    for (const [at, row] of rows.entries()) {
      await step(`${10 + at}-${row.toLowerCase().replaceAll(" ", "-")}`, () => hover(row), 2000);
    }
    await step("20-set-by-agent", () =>
      ask({ word: "set", scope: "user", name: "primary", value: "#ffffff" }),
    );
    assert.deepEqual(notShown, []);
  });
}

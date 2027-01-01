import assert from "node:assert/strict";
import { test } from "node:test";

import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const looks = [
  ["1280-light", { viewport: { width: 1280, height: 800 } }],
  ["1280-dark", { viewport: { width: 1280, height: 800 }, colorScheme: "dark" }],
  ["390-light", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }],
  ["zoom-200", { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 }],
  ["forced-colors", { viewport: { width: 1280, height: 800 }, forcedColors: "active" }],
] as const;
for (const [name, options] of looks) {
  test(`pictures ${name}`, { timeout: 100_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url } = await serveWithTool(cleanUp);
    const page = await (await newProfile("chromium", cleanUp, { ...options })).newPage();
    await page.goto(`${url}page`);
    if (name === "1280-dark") {
      await page.addStyleTag({ content: "html, body { background: #16181c; color: #ddd; }" });
    }
    const person = await personAt(page);
    await person.sees("Offline");
    await page.evaluate(() => {
      const actions = [
        { id: "load", title: "Load" },
        { id: "delete", title: "Delete" },
      ];
      const more = Array.from({ length: 12 }, (_, at) => ({
        id: `h${at}`,
        title: `Helper ${at + 1}`,
        actions,
      }));
      const entries = [
        { id: "dawn", title: "Dawn", description: "Cold, the lamp is on", actions },
        {
          id: "noon",
          title: "Noon on the hottest day of the year, with all windows open",
          description: "Warmth 38",
          actions,
        },
        { id: "storm", title: "Storm", actions: [{ id: "play", title: "Play" }] },
      ];
      const lists = {
        read: () => [
          { id: "saved", title: "Saved moments", entries },
          { id: "helpers", title: "Helpers", entries: more },
        ],
        act: () => Promise.reject(new Error("This is not recorded yet.")),
      };
      Object.assign(globalThis, { screenFeedback: { lists } });
    });
    await person.press("Page actions");
    await page.waitForTimeout(400);
    async function take(what: string) {
      await page.waitForTimeout(300);
      const all = (await page.screenshot()).toString("base64");
      for (let at = 0; at * 4000 < all.length; at += 1) {
        process.stdout.write(
          `PIC ${name}-${what} ${at} ${all.slice(at * 4000, (at + 1) * 4000)}\n`,
        );
      }
    }
    await take("rows");
    await person.press("Play: Storm");
    await person.sees("This is not recorded yet.");
    await page.keyboard.press("Tab");
    await take("answer");
    const last = await person.look((root) => {
      const ends = [...root.querySelectorAll(".page-lists, .collapsible")].map(
        (one) => one.getBoundingClientRect().bottom,
      );
      const keys = [...root.querySelectorAll<HTMLElement>(".page-lists button")];
      return (
        keys
          .filter(
            (one) =>
              one.ariaLabel?.startsWith("Load") &&
              one.getBoundingClientRect().bottom <= Math.min(...ends),
          )
          .at(-1)?.ariaLabel ?? ""
      );
    });
    await person.press(last);
    await take("answer-of-last");
    const answers = await person.look((root) =>
      [...root.querySelectorAll(".page-lists .answer")]
        .map((one) => one.textContent)
        .filter((one) => one !== ""),
    );
    assert.deepEqual(answers, ["This is not recorded yet.", "This is not recorded yet."]);
  });
}

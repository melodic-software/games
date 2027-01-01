import assert from "node:assert/strict";
import { test } from "node:test";

import type { BrowserContextOptions } from "playwright-core";

import { drivenAt } from "./fixtures/acceptance.ts";

const looks: Readonly<Record<string, BrowserContextOptions>> = {
  "1280-light": { viewport: { width: 1280, height: 800 } },
  "1280-dark": { viewport: { width: 1280, height: 800 }, colorScheme: "dark" },
  "390-light": { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  "390-dark": {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    colorScheme: "dark",
  },
  "2560-light": { viewport: { width: 2560, height: 1300 } },
  "3840-light": { viewport: { width: 3840, height: 2000 } },
  "3840-dark": { viewport: { width: 3840, height: 2000 }, colorScheme: "dark" },
  "zoom-200": { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  "forced-dark": {
    viewport: { width: 1280, height: 800 },
    forcedColors: "active",
    colorScheme: "dark",
  },
  "forced-light": {
    viewport: { width: 1280, height: 800 },
    forcedColors: "active",
    reducedMotion: "reduce",
  },
};
const long =
  "The button is easy to miss. Make it wider, keep the green, and leave room for a longer word in another language.";

for (const [name, options] of Object.entries(looks)) {
  test(`the whole way at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, name, "/acceptance/plants", options);
    const { page, person, step, press, has, on, draw, write, hit, note } = run;
    const isNarrow = (options.viewport?.width ?? 0) < 700;
    const unfold = async (): Promise<void> => {
      if (await has("Unfold")) {
        await press("Unfold");
      }
    };
    await step("start", async () => person.sees("Available").catch(() => person.sees("Offline")));
    await step("empty list", unfold);
    await step("empty files", () => press("Files"));
    await step("settings", async () => {
      await press("Comments");
      await press("Settings");
    });
    await step("settings unfolded", async () => {
      const names = await person.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".settings-fold")]
          .filter((one) => one.checkVisibility())
          .map((one) => one.textContent.trim()),
      );
      note(`Groups of settings: ${names.join(", ")}`);
      await press(names[0] ?? "Look");
    });
    await step("settings scrolled to the end", async () =>
      person.look((root) => {
        for (const one of root.querySelectorAll(".settings, .settings-list, .body, .desk *")) {
          if (one.scrollHeight > one.clientHeight + 4) {
            one.scrollTop = one.scrollHeight;
          }
        }
      }),
    );
    await step("settings closed by Escape", () => page.keyboard.press("Escape"));
    await step("place menu", () => press("Place"));
    await step("place menu closed", () => page.keyboard.press("Escape"));
    await step("other shapes menu", () => press("Other shapes"));
    await step("other shapes closed", () => page.keyboard.press("Escape"));
    await step("point is chosen", async () => {
      await press("Point");
      await person.mayMark();
    });
    await step("a thing is under the pointer", async () => {
      const { x, y } = await on("#new");
      if (!options.hasTouch) {
        await page.mouse.move(x, y, { steps: 3 });
      }
    });
    await step("marked", async () => {
      await hit(await on("#new"));
      await person.sees("Add");
    });
    await step("written", () => write(long));
    await step("details open", () => press("Details"));
    await step("menu of pictures", async () => {
      await press("Details");
      await press("Take a screenshot");
    });
    await step("picture added", async () => {
      await press("Visible page");
      await person.seesNoLonger("Saving file");
    });
    await step("added", async () => {
      await press("Add");
      await person.seesNoLonger("Send now");
    });
    await step("rectangle", async () => {
      const a = await on("#bed-2", 0.02);
      const b = await on("#bed-3", 0.5);
      await draw("Rectangle", { x: a.x, y: a.y - 14 }, { x: b.x, y: b.y + 14 });
      await write("These two are dry");
    });
    await step("ellipse", async () => {
      await press("Add");
      const a = await on("#title", 0.02);
      await draw("Ellipse", { x: a.x, y: a.y - 24 }, { x: a.x + 190, y: a.y + 26 });
      await write("Say for which week");
    });
    await step("arrow", async () => {
      await press("Add");
      await draw("Arrow", await on("#bed-5", 0.45), await on("#find", 0.5));
      await write("Move it here");
    });
    await step("pen", async () => {
      await press("Add");
      const a = await on("#bed-6", 0.05);
      await draw("Pen", a, { x: a.x + 140, y: a.y + 30 });
      await write("What is this?");
    });
    await step("whole page", async () => {
      await press("Add");
      await press("Whole page");
      await person.sees("Add");
      await write("Calm and clear");
    });
    await step("six wait", async () => {
      await press("Add");
      await person.seesNoLonger("Send now");
      await unfold();
    });
    await step("sent", async () => {
      await press("Send all");
      await person.seesNoLonger("Not sent");
    });
    await step("agent has read", async () => {
      await run.hears();
      await run.ask({ word: "progress", text: "Reading the styles of the watering plan" } as never);
    });
    await step("agent has replied", async () => {
      await run.replies(
        [
          "c1",
          "question",
          "It is 24 px wider now. Should the other two buttons of the page grow as well, or only this one?",
        ],
        ["c2", "in-progress", "Asking the sensors"],
        ["c3", "done", "The title names the week now."],
        ["c4", "declined", "The row has to stay with its plant."],
      );
    });
    for (const list of ["Question", "New", "Done", "All"]) {
      await step(`list ${list}`, () => press(list));
    }
    await step("conversation", async () => {
      await press("1");
      await person.sees("Should the other two");
    });
    await step("reply written", () =>
      write("Only this one, please. The others are fine as they are."),
    );
    await step("reply sent", async () => {
      await page.keyboard.press("Control+Enter");
    });
    await step("change of sent words", async () => {
      await press("1");
      await press("Change");
    });
    await step("changed words sent", async () => {
      await write(" And rounder.");
      await page.keyboard.press("Control+Enter");
    });
    await step("next comment", async () => {
      await press("2");
      await press("Next comment");
    });
    await step("withdrawn", () => press("Withdraw"));
    const closed = async (): Promise<void> => {
      if (await has("Close")) {
        await press("Close");
      }
    };
    await step("conversation closed", closed);
    await step("files", () => press("Files"));
    await step("file open", () => press("Open "));
    await step("next file", async () => {
      if (await has("Next file")) {
        await press("Next file");
      }
    });
    await step("file closed", () => press("Close the file"));
    await step("sort menu", async () => {
      await press("Comments");
      await press("Sort");
    });
    await step("search finds nothing", async () => {
      await page.keyboard.press("Escape");
      await press("Search comments");
      await write("zebra");
    });
    await step("search finds one", async () => {
      await page.keyboard.press("Control+A");
      await write("week");
    });
    await step("search is empty again", async () => {
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Backspace");
    });
    await step("marks hidden", () => press("Show marks"));
    await step("marks back", () => press("Show marks"));
    await step("page scrolled", async () => page.evaluate(() => scrollTo(0, 420)));
    await step("place shown from the list", () => press("Show the place of comment 1"));
    await step("reloaded", async () => {
      await page.reload();
      await person.sees("Show marks").catch(() => undefined);
    });
    if (!isNarrow) {
      for (const place of ["Left side", "Bottom side", "Right side", "Top left", "Loose"]) {
        await step(`at ${place}`, async () => {
          await unfold();
          await press("Place");
          await press(place);
        });
        if (place.endsWith("side")) {
          await step(`conversation at ${place}`, () => press("2"));
        }
      }
      await step("comments in an own window", async () => {
        await press("Place");
        await press("Bottom right");
        await closed();
        await press("Comments in a window of its own");
      });
      await step("conversation beside the own window", () => press("2"));
      await step("own window back", () => press("In the panel"));
    }
    await step("question before the history goes", async () => {
      await press("Settings");
      await press("Clear history");
    });
    await step("history is gone", () => press("Delete"));
    await step("folded", async () => {
      await page.keyboard.press("Escape");
      await press("Fold");
    });
    assert.deepEqual(run.failed(), []);
  });
}

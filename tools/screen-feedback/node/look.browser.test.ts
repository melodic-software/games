import assert from "node:assert/strict";
import { appendFileSync, chmodSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { asked, atRow, commentOnRow, type Name } from "./fixtures/asked.ts";
import { stageAt } from "./fixtures/callouts.ts";
import { startGame } from "./fixtures/canvas-game.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { stageWith, useTool } from "./fixtures/stage.ts";

const folder = process.env.LOOK_PICTURES ?? "pictures";
mkdirSync(folder, { recursive: true });
const html = readFileSync(new URL("./fixtures/accepted/page/light.html", import.meta.url), "utf8");
const kinds = ["ordinary", "forced"] as const;

async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(folder, `${name}.png`) });
}
const keysPressedThrough = (person: Person): Promise<string[]> =>
  person.look((root) => {
    const style = document.createElement("style");
    const nameOf = (one: Element | null): string =>
      `${one?.tagName}.${one?.getAttribute("class")} "${(one?.ariaLabel ?? one?.textContent ?? "").trim().slice(0, 40)}"`;
    const hits = (): [Element, number, number, Element | null][] =>
      [...root.querySelectorAll("button, [role='option'], input, textarea")]
        .filter((one) => one.checkVisibility())
        .flatMap((one) => {
          const { left, top, width, height } = one.getBoundingClientRect();
          return [0.2, 0.5, 0.8].map((part): [Element, number, number, Element | null] => {
            const [x, y] = [left + width * part, top + height / 2];
            return [one, x, y, root.elementFromPoint(x, y)];
          });
        });
    const isOn = (one: Element, hit: Element | null): boolean => hit !== null && one.contains(hit);
    const pressed = hits().filter(([one, , , hit]) => isOn(one, hit));
    style.textContent = "* { pointer-events: auto !important }";
    root.append(style);
    const found = pressed.flatMap(([one, x, y]) => {
      const top = root.elementFromPoint(x, y);
      return isOn(one, top) ? [] : [`${nameOf(one)} under ${nameOf(top)}`];
    });
    style.remove();
    return [...new Set(found)];
  });
function around(page: Page, prefix: string, person?: Person) {
  const notShown: string[] = [];
  return {
    notShown,
    async step(name: string, act: () => Promise<unknown>): Promise<void> {
      try {
        await act();
      } catch (error) {
        notShown.push(`${prefix}-${name}: ${String(error).slice(0, 300)}`);
      }
      await shoot(page, `${prefix}-${name}`);
      for (const one of person ? await keysPressedThrough(person) : []) {
        appendFileSync(join(folder, "pressed-through.txt"), `${prefix}-${name}: ${one}\n`);
      }
      appendFileSync(join(folder, "searched.txt"), person ? `${prefix}-${name}\n` : "");
    },
  };
}
async function unfold(person: Person): Promise<void> {
  const isFolded = await person.look((root) =>
    [...root.querySelectorAll("button")].some(
      (one) => one.ariaLabel === "Expand" && one.checkVisibility(),
    ),
  );
  if (isFolded) {
    await person.press("Expand");
  }
}
async function write(page: Page, person: Person, selector: string, words: string, key: string) {
  await useTool(page, person, "Point");
  const box = await page.locator(selector).first().boundingBox();
  await person.mark((box?.x ?? 0) + 8, (box?.y ?? 0) + 8);
  await person.write(words);
  await page.keyboard.press(key);
  await person.seesNoLonger("Send now");
}

for (const kind of kinds) {
  for (const width of [1280, 390]) {
    const prefix = `${kind}-${width}`;
    test(`the windows, ${prefix}`, { timeout: 240_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageWith(cleanUp, html, width);
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
        await page.evaluate(() => {
          document.body.style.display = "none";
          document.body.getBoundingClientRect();
          document.body.style.display = "";
        });
      }
      const { step, notShown } = around(page, prefix, person);
      await step("01-first", async () => undefined);
      await step("02-listening", async () => {
        await write(page, person, ".primary", "Make this larger.", "Control+Enter");
        const [{ id }] = (await ask({ word: "listen" })).batches;
        await ask({ word: "ack", batch: id });
        await ask({
          word: "reply",
          replies: [{ comment: "c1", status: "question", text: "How large? It has 36 px now." }],
        });
        await unfold(person);
        await person.sees("How large");
      });
      await step("03-waiting", () =>
        write(page, person, "tbody tr:nth-child(2) .tag", "Hard to read.", "Enter"),
      );
      await step("04-comment-open", async () => {
        await unfold(person);
        await person.press("1");
        await person.write("44 px, please");
      });
      await step("05-comment-closed", async () => {
        await page.keyboard.press("Escape");
      });
      await step("06-tool-chosen", () => useTool(page, person, "Rectangle"));
      await step("07-tool-off", () => page.keyboard.press("Escape"));
      await step("08-callouts", async () => {
        await ask({
          word: "callouts",
          callouts: [
            {
              selector: "h1",
              text: "The title is small",
              finding: {
                text: "Make it larger",
                evidence: [{ label: "Measurement", text: "24 px high", links: [] }],
              },
            },
            { selector: "thead th:nth-child(3)", text: "Weights are in kg now." },
          ],
        });
        await person.sees(width < 480 ? "Callouts out of view" : "Make it larger");
      });
      await step("09-settings", () => person.press("Settings"));
      await step("10-settings-end", () =>
        person.look((root) => {
          for (const one of root.querySelectorAll(
            ".settings:not([hidden]) > .settings-body, .foldable",
          )) {
            one.scrollTo({ top: 99_999 });
          }
        }),
      );
      await step("11-themes", () => person.press("Themes"));
      await step("12-look", () => person.pressByKeyboard("Customize theme"));
      await step("13-compare", () => person.pressByKeyboard("Compare"));
      await step("14-after-themes", async () => {
        await person.pressByKeyboard("Compare");
        await person.pressByKeyboard("Customize theme");
        await page.keyboard.press("Escape");
      });
      await step("15-files", async () => {
        await unfold(person);
        await person.press("Files");
      });
      await step("16-comments", () => person.press("Comments"));
      await step("17-clear-history", async () => {
        await person.press("Settings");
        await person.press("Clear history");
      });
      await step("18-at-the-side", async () => {
        await person.press("Cancel");
        await page.keyboard.press("Escape");
        await ask({
          word: "set",
          scope: "user",
          name: "windows.panel",
          value: { position: "right" },
        });
      });
      if (width > 480) {
        await step("19-side-with-comment", () => person.press("1"));
        await step("20-side-with-settings", () => person.press("Settings"));
        await step("21-side-with-themes", () => person.press("Themes"));
      }
      assert.deepEqual(notShown, []);
    });
  }
}

for (const kind of kinds) {
  for (const [name, answers] of [
    ["choose", ["Cards", "Next", "Keep 12 px", "Next", "Details"]],
    ["approve", ["Details", "Approve", "Send"]],
    ["guide", ["Done", "Next", "Details"]],
  ] as const satisfies readonly (readonly [Name, readonly string[]])[]) {
    for (const width of [1280, 390]) {
      const prefix = `${kind}-${width}-request-${name}`;
      test(`a request, ${prefix}`, { timeout: 120_000 }, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const changes = name === "approve" ? { "steps[0].target.selector": "#row-1" } : {};
        const { page, person } = await asked(cleanUp, name, changes, { width, height: 800 });
        if (kind === "forced") {
          await page.emulateMedia({ forcedColors: "active" });
        }
        const { step, notShown } = around(page, prefix, person);
        await step("0", async () => undefined);
        for (const [at, key] of answers.entries()) {
          await step(`${at + 1}-${key.toLowerCase().replaceAll(" ", "-")}`, () =>
            person.press(key),
          );
        }
        assert.deepEqual(notShown, []);
      });
    }
  }
}

for (const kind of kinds) {
  for (const width of [1280, 390]) {
    const prefix = `${kind}-${width}-page`;
    test(`what a page hands over, ${prefix}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageWith(cleanUp, html, width);
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
      }
      const { step, notShown } = around(page, prefix, person);
      await startGame(page);
      await step("1-comment", async () => {
        await person.press("Point");
        await person.mark(Math.min(400, width - 60), 300);
        await person.write("Too low");
        await page.keyboard.press("Control+Enter");
        await unfold(person);
        await person.press("1");
        await person.sees("Restore state");
      });
      await step("2-restored", () => person.press("Restore state"));
      await step("3-values", async () => {
        await page.keyboard.press("Escape");
        await unfold(person);
        await person.press("Page values");
      });
      await step("4-suggested", async () => {
        await person.look((root) =>
          root.querySelector<HTMLElement>(".row-number [tabindex='0']")?.focus(),
        );
        await page.keyboard.press("ArrowRight");
        await person.press("Suggest these values");
        await person.sees("Speed: 3");
      });
      await step("5-lists", async () => {
        await page.keyboard.press("Enter");
        await unfold(person);
        await person.press("Page actions");
      });
      await step("6-controls-off", async () => {
        await ask({ word: "set", scope: "user", name: "controls.arrow", value: "off" });
        await ask({ word: "set", scope: "user", name: "controls.search", value: "hidden" });
        await page.keyboard.press("Escape");
        await unfold(person);
      });
      assert.deepEqual(notShown, []);
    });
  }
}

const long =
  "The levels stay, because somebody else is playing them now. Try it again when the round is over, or ask the person who made them.";
for (const kind of kinds) {
  for (const [room, size] of Object.entries({
    "1280": { width: 1280, height: 800 },
    "390": { width: 390, height: 844 },
    zoom: { width: 640, height: 400 },
  })) {
    const prefix = `${kind}-${room}-round2`;
    test(`a refused action and open details, ${prefix}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, html, size.width);
      await page.setViewportSize(size);
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
      }
      const { step, notShown } = around(page, prefix, person);
      await step("1-details", async () => {
        await useTool(page, person, "Point");
        const box = await page.locator("h1").first().boundingBox();
        await person.mark((box?.x ?? 0) + 8, (box?.y ?? 0) + 8);
        await person.write("The title is easy to miss. Make it wider, and keep the green.");
        await person.press("Technical details that go along");
      });
      await step("2-closed", () => page.keyboard.press("Escape"));
      for (const length of [12, 2]) {
        await step(`3-list-${length}`, async () => {
          await page.evaluate(
            ({ refusal, all }) => {
              const entries = Array.from({ length: all }, (_, at) => ({
                id: `level-${at}`,
                title: `Level ${at + 1}`,
                actions: [
                  { id: "load", title: "Load" },
                  { id: "delete", title: "Delete", disabledReason: refusal },
                ],
              }));
              Object.assign(globalThis, {
                screenFeedback: {
                  lists: {
                    read: () => [{ id: "levels", title: "Levels", entries }],
                    act: () => Promise.reject(new Error(refusal)),
                  },
                },
              });
            },
            { refusal: long, all: length },
          );
          await unfold(person);
          await person.press("Page actions");
        });
        await step(`4-list-${length}-refused`, () => person.press("Load: Level 2"));
        await step(`4-list-${length}-refused-last`, () => person.press(`Delete: Level ${length}`));
        await step(`5-list-${length}-closed`, () => page.keyboard.press("Escape"));
      }
      await step("6-working", async () => {
        await page.evaluate(() => {
          const actions = [
            { id: "describe", title: "Describe" },
            { id: "delete", title: "Delete" },
          ];
          let entries = Array.from({ length: 12 }, (_, at) => ({
            id: `level-${at}`,
            title: `Level ${at + 1}`,
            actions,
          }));
          const describe = (entry: string) =>
            entries.map((one) =>
              one.id === entry ? { ...one, description: "Two doors and a key" } : one,
            );
          Object.assign(globalThis, {
            screenFeedback: {
              lists: {
                read: () => [{ id: "levels", title: "Levels", entries }],
                act: (_list: string, entry: string, action: string) => {
                  entries =
                    action === "delete"
                      ? entries.filter(({ id }) => id !== entry)
                      : describe(entry);
                },
              },
            },
          });
        });
        await unfold(person);
        await person.press("Page actions");
      });
      await step("7-working-described", () => person.press("Describe: Level 2"));
      await step("8-working-deleted", () => person.press("Delete: Level 2"));
      await step("9-working-last", () => person.press("Delete: Level 12"));
      await step("10-working-by-keyboard", async () => {
        await person.goToKey("Delete: Level 4");
        await page.keyboard.press("Enter");
      });
      await step("11-working-next-key", () => page.keyboard.press("Tab"));
      await step("12-working-first-entry", async () => {
        await person.goToKey("Delete: Level 1");
        await page.keyboard.press("Enter");
      });
      assert.deepEqual(notShown, []);
    });
  }
}

for (const kind of kinds) {
  for (const [room, size] of Object.entries({
    "1280": { width: 1280, height: 800 },
    zoom: { width: 640, height: 400 },
  })) {
    const prefix = `${kind}-${room}-own-windows`;
    test(`windows of their own, ${prefix}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await stageAt(cleanUp, "/bays", size);
      const { page, person, ask } = stage;
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
      }
      const { step, notShown } = around(page, prefix, person);
      await step("1-conversation", async () => {
        await commentOnRow(stage, "Wider");
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Send now");
        const [{ id }] = (await ask({ word: "listen" })).batches;
        await ask({ word: "ack", batch: id });
        await ask({
          word: "reply",
          replies: [{ comment: "c1", status: "question", text: "How wide?" }],
        });
        await unfold(person);
        await person.press("1");
      });
      await step("2-conversation-detached", () => person.press("Detach Conversation"));
      await step("3-files-detached", async () => {
        await person.press("Files");
        await person.press("Detach Files");
      });
      await step("4-loaded-again", async () => {
        await page.reload();
        await (await personAt(page)).seesKey("Settings");
      });
      assert.deepEqual(notShown, []);
    });

    test(`a question that waits, ${prefix}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await asked(cleanUp, "approve", atRow, size);
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
      }
      const { step, notShown } = around(page, `${kind}-${room}-question`, person);
      await step("1-written", async () => {
        await person.press("Details");
        await person.press("Ask a question");
        await person.write("Which button?");
      });
      await step("2-waits", () => person.press("Add"));
      assert.deepEqual(notShown, []);
    });

    test(`what the walk found, ${prefix}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const question = Array(3).fill("Which layout should this page use").join(" ");
      const stage = await asked(
        cleanUp,
        "choose",
        { "steps[0].questions[0].question": question },
        size,
      );
      const { page, person } = stage;
      await page.evaluate(() => {
        const sheet = document.createElement("style");
        sheet.textContent =
          "#save { background: #2563eb; color: #fff; border: 1px solid #2563eb; padding: 10px 30px } html[data-control-layout=cards] #save { background: none; color: #2563eb }";
        document.head.append(sheet);
        const key = document.createElement("button");
        key.id = "save";
        key.textContent = "New";
        document.body.append(key);
      });
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
      }
      const { step, notShown } = around(page, `${kind}-${room}-walk`, person);
      await step("1-three-lines", () => person.press("Cards"));
      await step("2-ring", async () => {
        await page.keyboard.press("Shift");
        await person.look((root) =>
          root
            .querySelector<HTMLElement>(".request-title")
            ?.focus({ focusVisible: true } as object),
        );
      });
      await step("3-own-words", async () => {
        await person.press("Details");
        await person.press("Something else, or a few words more");
        await person.write("A long thought about the whole page. ".repeat(14));
      });
      await step("4-sent", async () => {
        await person.press("Next");
        await person.press("Keep 12 px");
        await person.press("Next");
        await person.press("Send 2 answers");
        await person.sees("Sent. Thank you.");
      });
      await step("5-full-field", async () => {
        await commentOnRow(stage, "A long thought about the whole page. ".repeat(14));
      });
      assert.deepEqual(notShown, []);
    });

    test(`a setting that is not saved, ${prefix}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, personFile } = await openLoop(cleanUp);
      const page = await open("/page");
      await page.setViewportSize(size);
      const person = await personAt(page);
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
      }
      const { step, notShown } = around(page, `${kind}-${room}-not-saved`, person);
      await step("1-settings", () => person.press("Settings"));
      await step("2-not-saved", async () => {
        await person.press("Sends");
        await person.press("Adds");
        const settings = dirname(personFile);
        cleanUp.defer(() => chmodSync(settings, 0o755));
        chmodSync(settings, 0o555);
        await person.press("Reset all");
        await person.sees("Not saved. Try again.");
      });
      assert.deepEqual(notShown, []);
    });
  }
}

const darkHtml = readFileSync(
  new URL("./fixtures/accepted/page/dark.html", import.meta.url),
  "utf8",
);
for (const [look, body] of Object.entries({ dark: darkHtml, light: html })) {
  for (const kind of kinds) {
    const prefix = `${kind}-1280-marks-${look}`;
    test(`the edges of marks, ${prefix}`, { timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageWith(cleanUp, body, 1280);
      if (kind === "forced") {
        await page.emulateMedia({ forcedColors: "active" });
      }
      const { step, notShown } = around(page, prefix, person);
      await step("1-four-shapes", async () => {
        for (const [at, tool] of ["Rectangle", "Ellipse", "Arrow", "Pen"].entries()) {
          await useTool(page, person, tool);
          const [x, y] = [180 + at * 150, 260 + (at % 2) * 130];
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + 60, y, { steps: 4 });
          await page.mouse.move(x + 110, y + 70, { steps: 4 });
          await page.mouse.up();
          await person.sees("Add");
          await person.write(tool);
          await page.keyboard.press("Enter");
          await person.seesNoLonger("Send now");
        }
      });
      await step("2-callout", async () => {
        await ask({ word: "callouts", callouts: [{ selector: "h1", text: "The title is small" }] });
        await person.sees("The title is small");
      });
      assert.deepEqual(notShown, []);
    });
  }
}

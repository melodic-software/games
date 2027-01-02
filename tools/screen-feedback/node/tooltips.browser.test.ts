import assert from "node:assert/strict";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { cards, comment, inBrowser, middle, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const saysItself = "Last updated";
const unexplained = (person: Person): Promise<string[]> =>
  person.look((root, enough) => {
    const controls = "button, input, textarea, summary, a[href], [role=separator]";
    const plain = (words: string | null): string => (words ?? "").replaceAll(/\s+/g, " ").trim();
    return [...root.querySelectorAll<HTMLElement>(controls)]
      .filter((one) => one.checkVisibility())
      .filter((one) => {
        const words = plain(one.textContent);
        const namesIt = plain(one.ariaLabel) !== "" && plain(one.ariaLabel) !== words;
        const helpLine =
          one.closest(".settings-list") &&
          one.closest(".settings")?.querySelector(".settings-foot .value-help");
        if (helpLine) {
          helpLine.textContent = "";
          one.focus();
        }
        return !(
          one.title ||
          one.ariaDescription ||
          namesIt ||
          helpLine?.textContent ||
          words === enough
        );
      })
      .map(
        (one) => `${one.localName}.${one.className}: ${plain(one.ariaLabel ?? one.textContent)}`,
      );
  }, saysItself);

test("a tooltip comes for a mouse from the page, and goes with it", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  await person.seesKey("Settings");
  const key = await person.look((root) => {
    const { x = 0, y = 0 } =
      root.querySelector('[aria-label="Settings"]')?.getBoundingClientRect() ?? {};
    return { x: x + 8, y: y + 8 };
  });
  const tooltip = (): Promise<string> =>
    person.look((root) =>
      [...root.querySelectorAll(".tip:popover-open :is(.tip-name span, .tip-description)")]
        .filter((one) => one.checkVisibility())
        .map(({ textContent }) => textContent)
        .filter(Boolean)
        .join(": "),
    );
  const says = "Settings";
  for (const _ of ["first", "again"]) {
    await page.mouse.move(5, 5);
    assert.equal(await valueAtLast(tooltip, ""), "");
    await page.mouse.move(key.x, key.y);
    assert.equal(await valueAtLast(tooltip, says), says);
  }
  const nothing = await person.look((root) => {
    const bare = ".desk, .desk > header, .desk > footer, .keys";
    const { right, top, height } =
      root.querySelector(".desk")?.getBoundingClientRect() ?? new DOMRect();
    return Array.from({ length: Math.floor(height) * 60 }, (_, at) => ({
      x: right - 12 - (at % 60) * 2,
      y: top + 12 + Math.floor(at / 60),
    })).find(({ x, y }) => root.elementFromPoint(x, y)?.matches(bare));
  });
  assert.ok(nothing);
  await page.mouse.move(nothing.x, nothing.y);
  assert.equal(await valueAtLast(tooltip, ""), "");
  await page.waitForTimeout(600);
  assert.equal(await tooltip(), "", "where nothing is, the panel does not explain itself");
  await page.mouse.move(key.x, key.y);
  await page.mouse.down();
  await page.mouse.up();
  await person.sees("Theme");
  assert.equal(await valueAtLast(tooltip, ""), "", "a press closes it");
  await page.keyboard.press("Escape");
  await person.press("Position");
  const row = await person.look((root) => {
    const { x = 0, y = 0 } = root.querySelector(".menu-row")?.getBoundingClientRect() ?? {};
    return { x: x + 20, y: y + 10 };
  });
  await page.mouse.move(row.x, row.y);
  const explains = "Docks in this corner";
  assert.equal(await valueAtLast(tooltip, explains), explains);
});

test("while a person writes, no help stands over the page", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.goToKey("Point");
  await page.keyboard.press("Enter");
  await person.mayMark();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await person.sees("Add");
  await person.write("Wider");
  const helpOverPage = (): Promise<string | undefined> =>
    person.look((root) => root.querySelector(".tip:popover-open")?.textContent ?? undefined);
  await page.waitForTimeout(600);
  assert.equal(await helpOverPage(), undefined, "after a mark by key");
  await page.reload();
  await person.sees("Add");
  await page.waitForTimeout(600);
  assert.equal(await helpOverPage(), undefined, "after a reload");
});

test("what is sent says that the agent has not read it yet", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await stageWith(cleanUp, cards);
  const tooltip = (): Promise<string[] | undefined> =>
    person.look((root) =>
      root.querySelector<HTMLElement>(".presence")?.title.split("\n").slice(0, 2),
    );
  await comment(page, person, "#north");
  await person.press("Send all");
  const sent = ["Comments: Sent", "The agent has not read it yet."];
  assert.deepEqual(await valueAtLast(tooltip, sent), sent);
  const [{ id }] = (await ask({ word: "listen" })).batches;
  await ask({ word: "ack", batch: id });
  const state = async (): Promise<string | undefined> => (await tooltip())?.[0];
  assert.equal(await valueAtLast(state, "Comments: Read"), "Comments: Read");
});

test("every control of every window says what it does", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const { x, y } = await middle(page, "#save");
  const callouts = [
    {
      selector: "h1",
      text: "This is too small",
      finding: {
        text: "Make it larger",
        evidence: [{ label: "Measurement", text: "24 px high", links: [] }],
      },
    },
  ];
  await ask({ word: "callouts", callouts });
  await person.sees("Measurement");
  const openMenu = async (key: string): Promise<void> => {
    await page.keyboard.press("Escape");
    await person.press(key);
  };
  const windows: readonly (readonly [string, () => Promise<unknown>])[] = [
    ["empty", () => person.seesKey("Point")],
    [
      "a new comment",
      async () => {
        await useTool(page, person, "Point");
        await person.mark(x, y);
        await person.write("Wider");
      },
    ],
    [
      "the list with a question",
      async () => {
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Send now");
        const [{ id }] = (await ask({ word: "listen" })).batches;
        await ask({ word: "ack", batch: id });
        const replies = [{ comment: "c1", status: "question", text: "How wide?" }] as const;
        await ask({ word: "reply", replies: [...replies] });
        await person.sees("How wide?");
      },
    ],
    ["the other shapes", () => person.press("More shapes")],
    ["the positions", () => openMenu("Position")],
    ["the orders", () => openMenu("Sort")],
    [
      "the filter New",
      async () => {
        await page.keyboard.press("Escape");
        await person.press("Unread 1");
      },
    ],
    ["the conversation", () => person.press("1")],
    ["the pictures", () => person.press("Take a screenshot")],
    [
      "the conversation in a window",
      async () => {
        await page.keyboard.press("Escape");
        await person.press("Detach Conversation");
      },
    ],
    [
      "the settings",
      async () => {
        await person.press("Close");
        await person.press("Settings");
      },
    ],
    [
      "the themes with the values",
      async () => {
        await person.press("Themes");
        await person.pressByKeyboard("Customize theme");
        await person.pressByKeyboard("Save as");
      },
    ],
    [
      "everything at a side",
      () => ask({ word: "set", scope: "user", name: "windows.panel", value: { position: "left" } }),
    ],
  ];
  for (const [name, show] of windows) {
    await show();
    assert.deepEqual(await valueAtLast(() => unexplained(person), []), [], name);
  }
});

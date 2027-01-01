import assert from "node:assert/strict";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser, middle, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const unexplained = (person: Person): Promise<string[]> =>
  person.look((root) => {
    const controls = "button, input, textarea, summary, a[href], [role=separator]";
    const plain = (words: string | null): string => (words ?? "").replaceAll(/\s+/g, " ").trim();
    return [...root.querySelectorAll<HTMLElement>(controls)]
      .filter((one) => one.checkVisibility())
      .filter((one) => {
        const words = plain(one.textContent);
        const namesIt = plain(one.ariaLabel) !== "" && plain(one.ariaLabel) !== words;
        const helpLine = one.closest(".settings-list") && root.querySelector(".settings-help");
        if (helpLine) {
          helpLine.textContent = "";
          one.focus();
        }
        return !(one.title || one.ariaDescription || namesIt || helpLine?.textContent);
      })
      .map(
        (one) => `${one.localName}.${one.className}: ${plain(one.ariaLabel ?? one.textContent)}`,
      );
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
      recommendation: {
        verdict: "Make it larger",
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
    ["the other shapes", () => person.press("Other shapes")],
    ["the places", () => openMenu("Place")],
    ["the orders", () => openMenu("Sort")],
    [
      "the filter New",
      async () => {
        await page.keyboard.press("Escape");
        await person.press("New 1");
      },
    ],
    ["the conversation", () => person.press("1")],
    ["the pictures", () => person.press("Take a screenshot")],
    [
      "the conversation in a window",
      async () => {
        await page.keyboard.press("Escape");
        await person.press("Conversation in a window of its own");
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
      "everything at a side",
      () => ask({ word: "set", scope: "user", name: "windows.panel", value: { place: "left" } }),
    ],
  ];
  for (const [name, show] of windows) {
    await show();
    assert.deepEqual(await valueAtLast(() => unexplained(person), []), [], name);
  }
});

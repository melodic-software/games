import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import {
  cards,
  comment,
  inBrowser,
  middle,
  openLoopFor,
  stageWith,
  useTool,
} from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const isFocusSeen = (person: Person): Promise<boolean> =>
  person.look((root) => {
    const { activeElement } = root;
    const control = activeElement?.closest(".radio-group") ?? activeElement;
    const { x, y, width, height } = control?.getBoundingClientRect() ?? new DOMRect();
    const ends = [y + 2, y + height - 2];
    return ends.every((at) => control?.contains(root.elementFromPoint(x + width / 2, at)));
  });
const isSendSeen = (person: Person): Promise<boolean[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".editor footer .button")].map((key) => {
      const { x, y, width, height } = key.getBoundingClientRect();
      const ends = [y + 2, y + height - 2];
      return ends.every((at) => key.contains(root.elementFromPoint(x + width / 2, at)));
    }),
  );

async function openSettings(page: Page, person: Person): Promise<void> {
  await page.evaluate((html) => {
    document.body.innerHTML = html;
  }, cards);
  await comment(page, person, "#north");
  await person.press("Send all");
  await person.seesAllSent();
  await person.press("Settings");
}

suite("the room in the panel", () => {
  for (const width of [1280, 390]) {
    const at = `at ${width} px`;
    test(`the question before the history goes can be seen whole, ${at}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards, width);
      await openSettings(page, person);
      await person.press("Clear history");
      assert.equal(await valueAtLast(person.focused, "Cancel"), "Cancel");
      const covered = await person.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".history .sure :is(.told:not(:empty), button)")]
          .filter((one) => {
            const { x, y, width, height } = one.getBoundingClientRect();
            return !one.contains(root.elementFromPoint(x + width / 2, y + height - 2));
          })
          .map(({ textContent }) => textContent),
      );
      assert.deepEqual(covered, []);
    });

    test(`each setting that Tab reaches can be seen, ${at}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards, width);
      await openSettings(page, person);
      await person.goToKey("Settings");
      const seen: string[] = [];
      while (seen.at(-1) !== "Point" && seen.length < 40) {
        await page.keyboard.press("Tab");
        seen.push(await person.focused());
        assert.equal(await isFocusSeen(person), true, seen.join(", "));
      }
      assert.ok(seen.includes("Steps aside"), seen.join(", "));
    });

    test(`a long name ends before the keys, ${at}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const rows = ["Harbor", "Northgate", "Quarry", "Foundry"]
        .map((one) => `<tr><td id="${one}">${one}</td><td>Second quay at the harbor</td></tr>`)
        .join("");
      const table = `<style>td { padding: 8px 20px }</style><table>${rows}</table>`;
      const { page, person } = await stageWith(cleanUp, table, width);
      const [from, to] = [await middle(page, "#Harbor"), await middle(page, "#Foundry")];
      await useTool(page, person, "Pen");
      await byMouse(page, [from, { x: from.x + 180, y: from.y + 50 }, to], nowhere);
      await person.sees("Add");
      const room = await person.look((root) => {
        const name = root.querySelector(".editor h2");
        if (!name || name.textContent.length < 30) {
          throw new Error(`"${name?.textContent}" is not a long name.`);
        }
        const keys = [...root.querySelectorAll(".editor > header button")]
          .filter((key) => key.checkVisibility())
          .map((key) => key.getBoundingClientRect().left);
        return Math.min(...keys) - name.getBoundingClientRect().right;
      });
      assert.ok(room >= 0, `${room} px`);
    });

    test(`a long word breaks, and leaves each key in the panel, ${at}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards, width);
      await useTool(page, person, "Point");
      const { x, y } = await middle(page, "#north");
      await person.mark(x, y);
      await person.sees("Add");
      await person.write("x".repeat(288));
      const outside = await person.look((root) => {
        const panel = root.querySelector(".desk")?.getBoundingClientRect() ?? new DOMRect();
        return [...root.querySelectorAll(".editor :is(button, textarea)")]
          .filter((one) => one.checkVisibility())
          .filter((one) => {
            const { left, right } = one.getBoundingClientRect();
            return left < panel.left || right > panel.right;
          })
          .map((one) => one.ariaLabel ?? one.textContent);
      });
      assert.deepEqual(outside, []);
    });

    test(`the keys that send stay while words and files grow, ${at}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, folder } = await openLoopFor(width)(cleanUp);
      const page = await open("/page");
      await page.setViewportSize({ width, height: 844 });
      const person = await personAt(page);
      const names = ["one.csv", "two.csv", "three.csv"];
      const paths = names.map((name) => join(folder, name));
      for (const path of paths) {
        writeFileSync(path, "a,b");
      }
      await person.press("Whole page");
      for (const line of ["One", "two", "three", "four"]) {
        await person.write(line);
        await page.keyboard.press("Shift+Enter");
      }
      const chooser = page.waitForEvent("filechooser");
      await person.press("Add files");
      await (await chooser).setFiles(paths);
      await person.seesKey("Open three.csv");
      await person.seesNoLonger("Saving file");
      assert.deepEqual(await valueAtLast(() => isSendSeen(person), [true, true]), [true, true]);
    });
  }

  test(
    "on a phone the keys beside the field are as high as a finger needs",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person } = await stageWith(cleanUp, cards, 390);
      await person.press("Whole page");
      await person.sees("Add");
      const heights = await person.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".editor .writing-add")].map(
          (key) => key.offsetHeight,
        ),
      );
      assert.deepEqual(heights, [40, 40]);
    },
  );

  test("on a phone no key of the head or the tools is higher than wide", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person } = await stageWith(cleanUp, cards, 390);
    await person.seesKey("Settings");
    const tall = await person.look((root) =>
      [...root.querySelectorAll<HTMLElement>(".desk > header button, .tools > .at-end")]
        .filter((key) => key.checkVisibility() && key.offsetHeight > key.offsetWidth)
        .map((key) => `${key.ariaLabel}: ${key.offsetWidth} x ${key.offsetHeight}`),
    );
    assert.deepEqual(tall, []);
  });

  test(
    "each control of the settings and the tools has 24 px, and ends at the same edge",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openLoop(cleanUp);
      const person = await personAt(await open("/page"));
      await person.press("Settings");
      await person.sees("Theme");
      const small = await person.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".desk :is(button, .number-window)")]
          .filter((one) => one.checkVisibility())
          .map((one) => ({ one, box: one.getBoundingClientRect() }))
          .filter(({ box }) => Math.min(box.width, box.height) < 24)
          .map(
            ({ one, box }) => `${one.ariaLabel ?? one.textContent}: ${box.width} x ${box.height}`,
          ),
      );
      assert.deepEqual(small, []);
      const ends = await person.look((root) => {
        const last = root.querySelector(".layout-row > :last-child");
        const body = last?.closest(".settings-body");
        if (!last || !body) {
          throw new Error("The settings are not open.");
        }
        const edge = body.getBoundingClientRect().left + body.clientWidth;
        const room = Number.parseFloat(getComputedStyle(body).paddingRight);
        return [last.getBoundingClientRect().right, edge - room].map(Math.round);
      });
      assert.equal(ends[0], ends[1], "the keys for the size end where the other settings end");
    },
  );
});

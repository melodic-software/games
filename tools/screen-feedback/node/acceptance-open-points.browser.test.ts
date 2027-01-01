import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { backToList, drivenAt, expanded, looks, marked } from "./fixtures/acceptance.ts";

const pictures = process.env.ACCEPTANCE_PICTURES ?? "/tmp/acceptance-pictures";

function focusedIn(root: ShadowRoot): string {
  const one = root.activeElement;
  return one
    ? `${one.localName} "${one.ariaLabel ?? one.textContent?.trim().slice(0, 40)}"`
    : "nothing in the tool";
}
const seenOf = (selector: string) =>
  ({
    toString: () =>
      `(root) => [...root.querySelectorAll(${JSON.stringify(selector)})].filter((one) => one.checkVisibility() && one.textContent.trim()).map((one) => {
        const own = one.getBoundingClientRect(); let [top, bottom] = [Math.max(0, own.top), Math.min(innerHeight, own.bottom)];
        for (let at = one.parentElement; at; at = at.parentElement) if (getComputedStyle(at).overflowY !== "visible") { const r = at.getBoundingClientRect(); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
        return one.textContent.trim().slice(0, 50) + ": " + Math.round(own.height) + " px high, seen " + Math.max(0, Math.round(bottom - top)); })`,
  }) as unknown as (root: ShadowRoot) => string[];
const middleOf = (name: string) =>
  ({
    toString: () =>
      `(root) => { const box = [...root.querySelectorAll("button")].find((one) => one.ariaLabel?.startsWith("${name}"))?.getBoundingClientRect(); return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 }; }`,
  }) as unknown as (root: ShadowRoot) => { x: number; y: number } | undefined;

for (const [name, options] of Object.entries(looks)) {
  test(`what was left open at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `open-${name}`, "/acceptance/house", options);
    const { page, person, step, press, note, write, ask, has } = run;
    const set = (control: string, value?: string): Promise<unknown> =>
      ask({
        word: "set",
        name: `controls.${control}`,
        scope: "user",
        ...(value && { value }),
      } as never);
    const focus = async (when: string): Promise<void> => {
      const at = await person.look(focusedIn);
      note(
        `FOCUS ${when}: ${at}; page: ${await page.evaluate(() => document.activeElement?.localName)}`,
      );
    };
    const rect = async (when: string, selector: string): Promise<void> =>
      note(`SEEN ${when}: ${JSON.stringify(await person.look(seenOf(selector)))}`);
    const isTouch = options.hasTouch === true;
    const triesToSend = async (when: string): Promise<void> => {
      await focus(when);
      await page.keyboard.press("Control+Enter");
      await page.waitForTimeout(900);
      note(`SENT BY KEY ${when}: ${!(await has("Send now"))}`);
      if (await has("Send now")) {
        await press("Send now");
        await person.seesNoLonger("Send now");
      }
      await run.hears();
    };
    const suggested = async (): Promise<void> => {
      await press("Page values");
      await page.waitForTimeout(300);
      await page.evaluate("values.warmth.now = values.warmth.now === 30 ? 31 : 30; show()");
      await page.waitForTimeout(400);
      await press("Suggest these values");
      await person.sees("Add");
      await write("Warmer");
    };
    await step("start", () => expanded(run));
    await step("control: written and sent", async () => {
      await marked(run, "#open");
      await write("First");
      await triesToSend("after writing");
    });
    await step("values left out by mouse", async () => {
      await suggested();
      await press("Do not suggest these values");
      await page.waitForTimeout(300);
      await triesToSend("after the values are left out by mouse");
    });
    await step("values left out by key", async () => {
      await suggested();
      await person.look((root) =>
        root.querySelector<HTMLElement>("[aria-label='Do not suggest these values']")?.focus(),
      );
      await focus("before the key");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      await focus("after the values are left out by key");
      await page.keyboard.press("Tab");
      await focus("one Tab later");
      await press("Send now");
      await person.seesNoLonger("Send now");
      await run.hears();
    });
    await step("details open", async () => {
      await marked(run, "#open");
      await write("Second");
      await press("Details");
      await page.waitForTimeout(400);
      await rect("details", ".details, .details > *");
    });
    await step("control: a detail left out", async () => {
      await press("Leave out");
      await page.waitForTimeout(300);
      await triesToSend("after a detail is left out");
    });
    await step("a list refuses", async () => {
      await backToList(run);
      await press("Page actions");
      await press("Delete: Dawn");
      await page.waitForTimeout(400);
      await rect("refused", ".page-lists .answer:not(:empty), .settings > .told:not(:empty)");
    });
    await step("a list fails", async () => {
      await press("Play: Storm");
      await page.waitForTimeout(400);
      await rect("failed", ".page-lists .answer:not(:empty), .settings > .told:not(:empty)");
    });
    await step("off: the pointer rests on it", async () => {
      await backToList(run);
      await set("arrow", "off");
      await page.waitForTimeout(400);
      if (isTouch) {
        await press("Arrow");
      } else {
        const at = await person.look(middleOf("Arrow"));
        assert.ok(at);
        await page.mouse.move(at.x, at.y, { steps: 5 });
      }
      await page.waitForTimeout(1800);
      note(
        `OFF: ${await person.look((root) => JSON.stringify([...root.querySelectorAll("*")].filter((one) => one.children.length === 0 && one.checkVisibility() && one.textContent?.includes("turns it on")).map((one) => one.textContent)))}`,
      );
    });
    await step("control: the pointer rests on the pen", async () => {
      await set("arrow");
      const at = await person.look(middleOf("Pen"));
      assert.ok(at);
      await page.mouse.move(at.x, at.y, { steps: 5 });
      await page.waitForTimeout(1800);
    });
    await step("bed 3 in the upper half", async () => {
      await page.goto(new URL("/acceptance/plants", page.url()).href);
      await page.waitForTimeout(1000);
      await expanded(run);
      await page.evaluate(() => {
        const top = document.querySelector("#bed-3")?.getBoundingClientRect().top ?? 0;
        scrollTo(0, top - 60);
      });
      await page.waitForTimeout(300);
      await press("Point");
      await person.mayMark();
      const box = await page.locator("#bed-3 td:first-child").boundingBox();
      assert.ok(box);
      await run.hit({ x: box.x + 20, y: box.y + box.height / 2 });
      await person.sees("Add");
      await write("Lavender is dry");
      await press("Send now");
      await person.seesNoLonger("Send now");
      await run.hears();
      await run.rows("after bed 3");
    });
    await step("bed 3 is found", async () => {
      const { comments } = (await ask({ word: "comments" } as never)) as { comments?: unknown[] };
      note(`COMMENTS ${JSON.stringify(comments).slice(0, 1500)}`);
      const screenshot = join(run.loop.folder, "bed.png");
      for (const comment of ["c5", "c4"]) {
        const found = await ask({ word: "find", comment, screenshot } as never).catch(String);
        note(`FOUND ${comment}: ${JSON.stringify(found).slice(0, 1800)}`);
        if ((found as { screenshot?: string }).screenshot) {
          copyFileSync(screenshot, join(pictures, `open-${name}`, `found-${comment}.png`));
          break;
        }
      }
    });
    assert.deepEqual(run.failed(), []);
  });
}

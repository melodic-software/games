import assert from "node:assert/strict";
import { availableParallelism } from "node:os";
import { test } from "node:test";
import { Worker } from "node:worker_threads";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";

const rounds = 100;
const noteAll = (): void => {
  const noted: string[] = [];
  Reflect.set(globalThis, "noted", noted);
  const note = (what: string): void => {
    const active = document.activeElement;
    const inside = active?.shadowRoot?.activeElement?.localName ?? "";
    noted.push(
      `${(performance.timeOrigin + performance.now()).toFixed(1)} ${self === top ? "page" : "frame"} ${what} on ${active?.localName}${active?.id ? `#${active.id}` : ""} ${inside} ${document.hasFocus()}`,
    );
  };
  for (const type of [
    "focus",
    "blur",
    "focusin",
    "focusout",
    "keydown",
    "pointerdown",
    "pointerup",
    "input",
  ]) {
    addEventListener(
      type,
      (event) => {
        const key = event instanceof KeyboardEvent ? ` ${event.key}` : "";
        const at = event.target === window ? "window" : (event.target as Element).localName;
        note(`${type}${key} at ${at}`);
      },
      true,
    );
  }
  const { focus } = HTMLElement.prototype;
  HTMLElement.prototype.focus = function (...given) {
    note(`calls focus of ${this.localName}`);
    focus.apply(this, given);
    note(`called focus of ${this.localName}`);
  };
};
const readNotes = async (page: Page): Promise<string[]> =>
  (
    await Promise.all(
      page
        .frames()
        .map((frame) => frame.evaluate(() => Reflect.get(globalThis, "noted") as string[])),
    )
  )
    .flat()
    .toSorted();

for (const busy of [0, 1, 3]) {
  test(`a click into a frame, with ${busy} times the processors busy`, {
    timeout: 900_000,
  }, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    for (let at = 0; at < busy * availableParallelism(); at += 1) {
      const worker = new Worker("for (;;) {}", { eval: true });
      cleanUp.defer(async () => void (await worker.terminate()));
    }
    const loop = await openLoop(cleanUp);
    const page = await loop.open("/prototype");
    await page.addInitScript(noteAll);
    const plain = await page.context().browser()?.newContext();
    assert.ok(plain);
    const control = await plain.newPage();
    await control.addInitScript(noteAll);
    const lost = { tool: 0, control: 0 };
    for (let round = 0; round < rounds; round += 1) {
      await page.reload();
      const person = await personAt(page);
      await person.press("Whole page");
      await person.write("One");
      const note = page.frameLocator("iframe").locator("#note");
      await note.click();
      await page.keyboard.type("Mine");
      const seen = [await note.inputValue(), await person.words("Comment")];
      if (seen.join() !== "Mine,One") {
        lost.tool += 1;
        t.diagnostic(
          `TOOL ${busy} round ${round}: ${JSON.stringify(seen)}\n${(await readNotes(page)).slice(-60).join("\n")}`,
        );
      }
      await control.bringToFront();
      await control.goto(page.url());
      await control.evaluate(() => {
        const field = document.createElement("textarea");
        document.body.append(field);
        field.focus();
      });
      await control.keyboard.type("One");
      const other = control.frameLocator("iframe").locator("#note");
      await other.click();
      await control.keyboard.type("Mine");
      const alone = [
        await other.inputValue(),
        await control.locator("body > textarea").inputValue(),
      ];
      if (alone.join() !== "Mine,One") {
        lost.control += 1;
        t.diagnostic(
          `CONTROL ${busy} round ${round}: ${JSON.stringify(alone)}\n${(await readNotes(control)).slice(-60).join("\n")}`,
        );
      }
      await page.bringToFront();
    }
    t.diagnostic(`RESULT busy ${busy}: ${JSON.stringify(lost)} of ${rounds}`);
    await plain.close();
    assert.equal(rounds, 100);
  });
}

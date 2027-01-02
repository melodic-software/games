import { test } from "node:test";

import type { CDPSession } from "playwright-core";

import { cards, inBrowser, stageWith, useTool } from "./fixtures/stage.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const line = (...words: unknown[]): string => `${words.join(" ")}\n`;
const variants: readonly (readonly [string, number, boolean])[] = [
  ["fast", 0, false],
  ["slow 1500", 1500, false],
  ["slow 2400", 2400, false],
  ["slow 3500", 3500, false],
  ["slow 9000", 9000, false],
  ["fails", 0, true],
];
for (const [name, milliseconds, isFailing] of variants) {
  test(name, { ...inBrowser, timeout: 60_000 }, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    await useTool(page, person, "Ellipse");
    await byMouse(
      page,
      [
        { x: 500, y: 420 },
        { x: 700, y: 540 },
      ],
      nowhere,
    );
    await person.sees("An ellipse on");
    await person.write("One");
    await person.press("Add");
    await person.seesNoLonger("Send now");
    let isOn = false;
    const driver = Object.getPrototypeOf(await page.context().newCDPSession(page));
    const { send } = driver;
    t.mock.method(driver, "send", async function (this: CDPSession, word: string, given?: object) {
      if (word === "Page.captureScreenshot" && isOn) {
        await new Promise((later) => setTimeout(later, milliseconds));
        if (isFailing) {
          throw new Error("no picture");
        }
      }
      return send.call(this, word, given);
    });
    const seenNow = () =>
      person.look((root) => ({
        rows: [...root.querySelectorAll(".thread")].map((one) => one.textContent),
        told: [...root.querySelectorAll(".told, .trouble")]
          .map((one) => one.textContent)
          .filter(Boolean),
        editor: root.querySelector<HTMLElement>(".editor")?.hidden,
      }));
    const start = performance.now();
    const say = async (when: string) =>
      process.stdout.write(
        line(
          "SEEN",
          name,
          Math.round(performance.now() - start),
          when,
          JSON.stringify(await seenNow()),
        ),
      );
    await person.press("Whole page");
    isOn = true;
    await person.press("Take a screenshot");
    await person.press("Visible page");
    await person.sees("The whole page");
    await say("before");
    await person.press("Send all");
    await say("pressed");
    await person
      .seesAllSent()
      .catch((error) =>
        process.stdout.write(line("SEEN", name, "not all sent", String(error).slice(0, 300))),
      );
    await say("all sent");
    const c2 = await ask({ word: "comments", comment: "c2" }).catch((error) => String(error));
    process.stdout.write(line("SEEN", name, "asked", JSON.stringify(c2).slice(0, 400)));
    await new Promise((later) => setTimeout(later, 3000));
    await say("later");
  });
}

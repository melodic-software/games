import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";

import type { Page } from "playwright-core";

import { isControl } from "../core/controls.ts";
import { allRules } from "../core/settings.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const controls = allRules.flatMap(([setting, { title }]) => {
  const name = setting.replace("controls.", "");
  return isControl(name) ? [{ name, title }] : [];
});
const corners = [
  { x: 60, y: 200 },
  { x: 160, y: 260 },
];
const seenOn = (person: Person): Promise<readonly string[]> =>
  person.look((root) => [
    ...new Set(
      [...root.querySelectorAll<HTMLElement>("[data-control]")]
        .filter((one) => [one, ...one.querySelectorAll("*")].some((part) => part.checkVisibility()))
        .map((one) => one.dataset.control ?? ""),
    ),
  ]);
const keysInHand = (person: Person): Promise<readonly string[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>('.tools [aria-pressed="true"]')]
      .map((one) => one.dataset.control ?? "")
      .filter((name) => name !== "marks"),
  );

suite("controls", { skip: inBrowser.skip }, () => {
  const cleanUp = new AsyncDisposableStack();
  let loop: Loop;
  let page: Page;
  let person: Person;
  const set = (name: string, value?: string) =>
    loop.ask({
      word: "set",
      name: `controls.${name}`,
      scope: "user",
      ...(value !== undefined && { value }),
    });
  async function isSeen(name: string, wanted: boolean): Promise<void> {
    const look = async (): Promise<boolean> => (await seenOn(person)).includes(name);
    assert.equal(await valueAtLast(look, wanted), wanted, name);
  }
  async function begin(): Promise<void> {
    await page.keyboard.press("Alt+Shift+F");
    await person.mayMark();
    await byMouse(page, corners, nowhere);
    await person.seesKey("Send now");
  }
  async function send(words: string): Promise<{ readonly id: string; readonly number: number }> {
    await person.write(words);
    await person.press("Send now");
    const [batch] = (await loop.ask({ word: "listen" })).batches;
    assert.equal(batch.comments[0].text, words);
    await loop.ask({ word: "ack", batch: batch.id });
    return { id: batch.comments[0].comment, number: batch.comments[0].number };
  }
  async function clear(): Promise<void> {
    await loop.ask({ word: "clear" });
    const isWriting = async () => (await loop.ask({ word: "comments" })).isEditorOpen;
    assert.equal(await valueAtLast(isWriting, false), false);
  }

  before(async () => {
    loop = await openLoop(cleanUp);
    page = await loop.open("/next");
    person = await personAt(page);
    await person.seesKey("Collapse");
  });
  after(() => cleanUp.disposeAsync());

  for (const { name, title } of controls) {
    test(`with "${title}" hidden a comment is written and sent`, inBrowser, async () => {
      await set(name, "hidden");
      await begin();
      await isSeen(name, false);
      await send(`Without ${title}`);
      await set(name);
      await clear();
    });
  }

  test("what is off stays in its place, says why, and does nothing", inBrowser, async () => {
    const help = (): Promise<string> =>
      person.look((root) => {
        const key = root.querySelector<HTMLElement>('button[data-control="point"]');
        return key?.title || key?.ariaDescription || "";
      });
    const usualHelp = await help();
    assert.match(usualHelp, /\w$/);
    await person.press("Point");
    await person.mayMark();
    await set("point", "off");
    const inHand = (): Promise<string> => keysInHand(person).then(String);
    assert.equal(await valueAtLast(inHand, "rectangle"), "rectangle");
    await person.press("Point");
    assert.equal(await inHand(), "rectangle");
    assert.equal(await help(), `${usualHelp}. Off. The settings turn it on.`);
    await set("rectangle", "hidden");
    assert.equal(await valueAtLast(inHand, "ellipse"), "ellipse");
    await page.keyboard.press("Alt+Shift+F");
    assert.equal(await valueAtLast(inHand, ""), "");
    await set("point");
    await set("rectangle");
    assert.equal(await valueAtLast(help, usualHelp), usualHelp);
    await person.press("Point");
    assert.equal(await valueAtLast(inHand, "point"), "point");
    await person.press("Point");
  });

  test("the letter of a hidden tool or list does nothing", inBrowser, async () => {
    await set("pen", "hidden");
    await set("files", "hidden");
    await isSeen("pen", false);
    await person.press("Collapse");
    await person.goToKey("Arrow");
    const inHand = (): Promise<string> => keysInHand(person).then(String);
    for (const letter of ["D", "F"]) {
      await page.keyboard.press(letter);
    }
    await page.keyboard.press("A");
    assert.equal(await valueAtLast(inHand, "arrow"), "arrow");
    await person.press("Arrow");
    await person.press("Expand");
    await set("pen");
    await set("files");
  });

  test(
    "with all hidden the person still answers, and the settings bring all back",
    inBrowser,
    async () => {
      const callouts = [{ selector: "#save", text: "Too small for a finger" }];
      await begin();
      const whileWriting = await seenOn(person);
      const { id, number } = await send("Too narrow");
      await loop.ask({ word: "callouts", callouts });
      await isSeen("comments", true);
      const afterwards = await seenOn(person);
      await person.press("Files");
      await isSeen("files", true);
      const shown = new Set([...whileWriting, ...afterwards, "files"]);
      const notShown = controls.map(({ name }) => name).filter((name) => !shown.has(name));
      assert.deepEqual(
        notShown.filter((name) => name !== "rectangle" && name !== "ellipse"),
        ["callouts", "themes"],
      );
      const hasCallout = () => person.look((root) => root.querySelector(".callout") !== null);
      assert.equal(await valueAtLast(hasCallout, true), true);

      for (const { name } of controls) {
        await set(name, "hidden");
      }
      const seen = (): Promise<string> => seenOn(person).then(String);
      assert.equal(await valueAtLast(seen, ""), "");
      assert.equal(await valueAtLast(hasCallout, false), false);
      const { note } = await loop.ask({ word: "callouts", callouts });
      assert.match(note, /hidden by the setting "controls\.callouts"/);
      await page.keyboard.press("Alt+Shift+F");
      const reply = { comment: id, status: "in-progress", text: "Measuring" } as const;
      await loop.ask({ word: "reply", replies: [reply] });
      const pin = await person.pinAt(String(number));
      await page.mouse.click(pin.x, pin.y);
      await person.sees("Measuring");
      await person.write("Thank you");
      await person.press("Send now");
      const [{ comments }] = (await loop.ask({ word: "listen" })).batches;
      assert.equal(comments[0].comment, id);

      await person.press("Settings");
      await person.seesNoKey("Themes");
      await person.press("Controls");
      await person.press("Reset all");
      await isSeen("point", true);
      assert.equal(await valueAtLast(hasCallout, true), true);
    },
  );
});

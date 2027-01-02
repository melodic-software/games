import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { type Changes, questions } from "../core/fixtures/changed-request.ts";
import { asked, atRow, commentOnRow, type Name, request } from "./fixtures/asked.ts";
import { inBrowser, type Stage } from "./fixtures/callouts.ts";
import { openLoopOfNewPerson } from "./fixtures/loop.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { longerThanAnyWait } from "./fixtures/tooltip.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const field = "In your own words";
const words = "a bad draft of 2 pages";

const asRead = (person: Person) =>
  person.look((root) => {
    const field = root.activeElement;
    const box = field?.getBoundingClientRect() ?? new DOMRect();
    const ends = [box.top + 2, box.bottom - 2].map((down) =>
      root.elementFromPoint(box.left + box.width / 2, down),
    );
    const hint = root.querySelector(".request .told")?.getBoundingClientRect() ?? new DOMRect();
    return {
      written: field instanceof HTMLTextAreaElement ? field.value : undefined,
      tool: root.querySelector('.tool[aria-pressed="true"]')?.ariaLabel ?? "",
      isWhole: ends.every((seen) => seen === field),
      isHintAtField: Math.max(box.top - hint.bottom, hint.top - box.bottom) < 24,
      isPanelSmall: root.querySelector(".request-keys")?.checkVisibility() === false,
    };
  });
const goneOn = { written: words, tool: "", isWhole: true, isPanelSmall: true };
const optionsThatAsk = [
  { id: "fits", label: "It fits" },
  { id: "tight", label: "Too tight", needs: "text" },
  { id: "loose", label: "Too loose", needs: "text" },
];
const asking = (changes: object): Changes => ({
  ...atRow,
  "steps[0].questions[0]": { id: "fit", question: "How does it fit?", ...changes },
});
const list = asking({
  kind: "single-select",
  options: [...optionsThatAsk, { id: "other", label: "Another trouble" }],
});
interface Way {
  readonly about: string;
  readonly name: Name;
  readonly changes: Changes;
  readonly option: string;
}
const ways: readonly Way[] = [
  { about: "an option shown as a key", name: "approve", changes: atRow, option: "Request changes" },
  { about: "an option of a list", name: "approve", changes: list, option: "2" },
  {
    about: "a switch that changes the page",
    name: "approve",
    changes: asking({
      kind: "single-select",
      options: optionsThatAsk.map((one) => ({ ...one, sets: { look: "before" } })),
    }),
    option: "Too tight",
  },
  {
    about: "one of several options",
    name: "approve",
    changes: asking({ kind: "multi-select", options: optionsThatAsk }),
    option: "Too tight",
  },
];

for (const kind of kinds) {
  for (const { room, options } of [
    { room: "on a desktop", options: { viewport: { width: 1600, height: 900 } } },
    {
      room: "by touch",
      options: {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        ...(kind !== "firefox" && { isMobile: true }),
      },
    },
  ]) {
    const here = { skip: whyNot(kind), timeout: 60_000 };
    test(`what is typed after the choice is in the field ${room} in ${kind}`, here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url, ask } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp, options)).newPage();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.seesKey("Point");
      await ask({ word: "request", request: request("approve", atRow) });
      await person.sees("Is it good to merge?");
      if (options.hasTouch) {
        const { x, y } = await person.look((root) => {
          const option = root.querySelector(".choices label:last-child");
          return option?.getBoundingClientRect().toJSON() as DOMRect;
        });
        await page.touchscreen.tap(x + 10, y + 10);
      } else {
        await person.press("Request changes");
      }
      assert.equal(await valueAtLast(person.focused, field), field);
      await page.keyboard.type(words);
      const { isHintAtField, ...seen } = await asRead(person);
      assert.deepEqual(seen, goneOn);
      await page.keyboard.press("Enter");
      await person.sees('"Request changes" with your words');
    });
  }
}

const marking: Readonly<
  Record<string, (stage: Pick<Stage, "person" | "page">) => Promise<unknown>>
> = {
  "a comment": async (stage) => {
    await commentOnRow(stage, "Too dark");
    await stage.person.press("Add");
    await stage.person.seesNoLonger("Send now");
  },
  "a mark that was given up": async ({ person, page }) => {
    await person.press("Point");
    await page.keyboard.press("Escape");
  },
};

suite("an answer that asks for words", { concurrency: 3 }, () => {
  for (const [about, mark] of Object.entries(marking)) {
    test(`after ${about} the field opens for a new person too`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask } = await openLoopOfNewPerson(cleanUp);
      const page = await open("/bays");
      const person = await personAt(page);
      await ask({ word: "request", request: request("approve", atRow) });
      await person.sees("Is it good to merge?");
      await mark({ person, page });
      await person.press("Request changes");
      await person.seesKey(field);
      assert.equal(await valueAtLast(person.focused, field), field);
      await page.keyboard.type(words);
      assert.equal((await asRead(person)).written, words);
    });
  }

  for (const { about, name, changes, option } of ways) {
    test(`${about} brings its field, and the hint stands at it`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, page } = await asked(cleanUp, name, changes);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      if (option === "2") {
        await person.goToKey("Details");
        await page.keyboard.press(option);
      } else {
        await person.pressSlowly(option);
      }
      await person.sees("needs a few words, here or in a comment.");
      assert.equal(await person.focused(), field);
      const before = await asRead(person);
      assert.deepEqual(before, { ...goneOn, written: "", isHintAtField: true });
      await page.keyboard.type(words);
      const { isHintAtField, ...seen } = await asRead(person);
      assert.deepEqual(seen, goneOn);
    });
  }

  test(
    "the options stay where they were, and the field goes with its answer",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, page } = await asked(cleanUp, "approve", atRow);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const places = () =>
        person.look((root) =>
          [...root.querySelectorAll(".choices label, .request-foot button")].map(
            (one) => one.getBoundingClientRect().top,
          ),
        );
      const before = await places();
      await person.pressSlowly("Request changes");
      await person.seesKey(field);
      assert.deepEqual(await places(), before);
      await person.pressSlowly("Approve");
      await person.seesNoKey(field);
      assert.deepEqual(await places(), before);
    },
  );

  test("with the details open it gets the focus too", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "approve", atRow);
    await person.press("Details");
    await person.pressSlowly("Request changes");
    await page.keyboard.type(words);
    const { written, tool } = await asRead(person);
    assert.deepEqual({ written, tool }, { written: words, tool: "" });
  });

  test(
    "arrow keys go on through the options, and a letter begins the words",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const changes = asking({ kind: "single-select", options: optionsThatAsk });
      const { person, page } = await asked(cleanUp, "approve", changes);
      await person.goToKey("It fits");
      await person.look((root) => root.querySelector<HTMLInputElement>(".choices input")?.focus());
      await page.keyboard.press("ArrowRight");
      await person.sees('"Too tight" needs');
      await page.keyboard.press("ArrowRight");
      await person.sees('"Too loose" needs');
      await page.keyboard.type(words);
      const { isHintAtField, ...seen } = await asRead(person);
      assert.deepEqual(seen, goneOn);
    },
  );

  test(
    "no help stands over the question until the person comes to the field",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, page } = await asked(cleanUp, "approve", list);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const help = () =>
        person.look(
          (root) => root.querySelector(".tip:popover-open .tip-description")?.textContent ?? "",
        );
      await person.goToKey("Details");
      await page.keyboard.press("2");
      await person.seesKey(field);
      assert.equal(await person.focused(), field);
      await page.waitForTimeout(longerThanAnyWait);
      assert.equal(await help(), "");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      assert.equal(await person.focused(), field);
      const says = "Say it in your own words. Enter goes on.";
      assert.equal(await valueAtLast(help, says), says);
    },
  );

  test("a question for words has the focus in its field", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "approve", {
      steps: [
        { id: "first", questions: [questions.mark] },
        { id: "next", questions: [{ ...questions.text, id: "why" }] },
      ],
    });
    await person.press("Details");
    await person.press("Skip");
    await person.sees("Why?");
    await page.keyboard.type(words);
    assert.equal(await valueAtLast(async () => (await asRead(person)).written, words), words);
    await page.keyboard.press("Enter");
    await person.sees("Check before you send");
  });
});

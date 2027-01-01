import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { longestDoubleTapMilliseconds } from "../browser/second-tap.ts";
import { asked, atRow, commentOnRow, request } from "./fixtures/asked.ts";
import { inBrowser, type Stage } from "./fixtures/callouts.ts";

type Person = Pick<Stage, "person">;

const boxes = ({ person }: Person) =>
  person.look((root) => {
    const boxOf = (one: Element | null | undefined) => {
      const { top = 0, bottom = 0, left = 0, height = 0 } = one?.getBoundingClientRect() ?? {};
      return { top, bottom, left, height };
    };
    const keyNamed = (words: string): Element | undefined =>
      [...root.querySelectorAll(".request :is(button, label)")].find(
        (one) => one.checkVisibility() && one.textContent?.includes(words),
      );
    const names = ["Before", "Approve", "Request changes", "Details"];
    return {
      panel: boxOf(root.querySelector(".desk")),
      hint: boxOf(root.querySelector(".request .told")),
      keys: names.map((name) => boxOf(keyNamed(name))),
    };
  });

const unseen = ({ person }: Person, wanted: readonly string[]): Promise<string[]> =>
  person
    .look((root) =>
      [...root.querySelectorAll(".desk :is(button, a, label, h2, h3, textarea)")].flatMap((one) => {
        const { x, y, width, height } = one.getBoundingClientRect();
        const ends = [y + 2, y + height - 2].map((down) =>
          root.elementFromPoint(x + width / 2, down),
        );
        const isSeen = width > 1 && ends.every((seen) => seen && one.contains(seen));
        return isSeen ? [one.ariaLabel ?? one.textContent ?? ""] : [];
      }),
    )
    .then((seen) => wanted.filter((words) => !seen.some((one) => one.startsWith(words))));

suite("the panel while a request is open", { concurrency: 3 }, () => {
  test("it is as high as the question, and a hint moves nothing in it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person, page } = stage;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const before = await boxes(stage);
    assert.ok(before.panel.height < 140, `${before.panel.height} pixels high`);
    await person.pressSlowly("Approve");
    await person.sees('Goes out with "Send": "Approve".');
    const { panel, hint, keys } = await boxes(stage);
    assert.deepEqual(panel, before.panel);
    assert.ok(hint.height > 0 && hint.bottom < panel.top, "the hint stands above the panel");
    const [lever, approve, changes] = keys.map(({ top, bottom }) => (top + bottom) / 2);
    assert.ok(approve === changes && Math.abs(Number(lever) - Number(approve)) < 4, "one row");
  });

  test("it stays small after sending, until the person opens it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person, page } = stage;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.pressSlowly("Approve");
    await person.pressSlowly("Send");
    await person.sees("Sent. Thank you.");
    const sent = await boxes(stage);
    assert.ok(sent.panel.height < 140, `${sent.panel.height} pixels high`);
    assert.deepEqual(await unseen(stage, ["Sent. Thank you.", "Withdraw my answers"]), []);
    await person.seesNoKey("Send all");

    await page.waitForTimeout(longestDoubleTapMilliseconds);
    await person.pressSlowly("Details");
    assert.deepEqual(await unseen(stage, ["The new start screen", "Ask a question"]), []);
    await person.seesNoKey("Skip");
    await person.seesNoKey("Back");
    await person.pressSlowly("Details");

    await commentOnRow(stage, "Too dark");
    await person.press("Send all");
    await person.seesNoKey("Send all");
  });

  test("details open at 200 % and hide neither question nor options", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose", {}, { width: 640, height: 400 });
    const always = ["Which layout", "Table", "Cards", "Board", "Details", "Next"];
    assert.deepEqual(await unseen(stage, always), []);
    await stage.person.press("Details");
    assert.deepEqual(await unseen(stage, [...always, "Settings", "Place"]), []);
  });

  test(
    "at 200 % a field that is asked for is whole, also after an older request",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "choose", {}, { width: 640, height: 400 });
      const { person, page, ask } = stage;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await person.press("Cards");
      await person.press("Next");
      await person.press("Keep 12 px");
      await ask({ word: "request", request: request("guide") });
      await person.sees("Join a table");
      await person.pressSlowly("Could not");
      await person.pressSlowly("Next");
      await person.sees('"Could not" needs a few words');
      const wanted = [
        "In your own words",
        "Join a table",
        "Done",
        "Could not",
        "Open the page",
        "Next",
      ];
      assert.deepEqual(await unseen(stage, wanted), []);
      await page.keyboard.type("The link was old");
      assert.deepEqual(await unseen(stage, wanted), []);
    },
  );

  test("at the top, details and hint open downwards", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person } = stage;
    await person.press("Details");
    await person.press("Place");
    await person.press("Top right");
    await person.press("Approve");
    const open = await boxes(stage);
    assert.ok(open.hint.top > open.panel.bottom, "the hint stands below the panel");
    await person.press("Details");
    const closed = await boxes(stage);
    assert.deepEqual(closed.keys.at(-1), open.keys.at(-1), "the key that was pressed stays");
    assert.ok(closed.panel.height < open.panel.height);
  });

  test("a comment is written while the question stays in view", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    await commentOnRow(stage, "Too dark");
    assert.deepEqual(await unseen(stage, ["Is it good", "Approve", "Comment", "Send"]), []);
  });

  test("it says that a comment is not sent, and leads to it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person, page } = stage;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.seesNoKey("Not sent yet: 0");
    await commentOnRow(stage, "Too dark");
    await person.pressSlowly("Add");
    await person.seesNoKey("Send now");
    await person.seesKey("Not sent yet: 1");
    const small = await boxes(stage);
    assert.ok(small.panel.height < 190, `${small.panel.height} pixels high`);
    await person.seesNoKey("Send all");
    assert.deepEqual(await unseen(stage, ["Not sent yet: 1", "Send", "Approve"]), []);
    await person.pressSlowly("Not sent yet: 1");
    await person.seesKey("Send now");
    assert.equal(await person.words("Comment"), "Too dark");
    assert.deepEqual(await unseen(stage, ["Approve"]), []);
  });
});

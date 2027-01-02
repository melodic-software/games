import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { asked, atRow, commentOnRow, request, responsesTo } from "./fixtures/asked.ts";
import { inBrowser, type Stage } from "./fixtures/callouts.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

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

const countsIn = ({ person }: Person) =>
  person.look((root) =>
    [...root.querySelectorAll(".desk .count-badge")]
      .filter((one) => one.checkVisibility({ visibilityProperty: true }))
      .map((one) => one.closest("button")?.textContent),
  );

suite("the panel while a request is open", { concurrency: 3 }, () => {
  test("The Details of a finished request took a row below Send all.", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person } = stage;
    await person.press("Approve");
    await person.press("Send");
    await person.sees("Sent. Thank you.");
    await commentOnRow(stage, "Wider");
    await person.seesKey("Send now");
    const { details, title, sign, inFoot } = await person.look((root) => {
      const middlesOf = (selector: string): number[] =>
        [...root.querySelectorAll(selector)]
          .filter((one) => one.checkVisibility({ visibilityProperty: true }))
          .map((one) => {
            const { top, bottom } = one.getBoundingClientRect();
            return Math.round((top + bottom) / 2);
          });
      return {
        details: middlesOf(".request .collapse"),
        title: middlesOf(".request-title"),
        sign: middlesOf(".desk .presence svg"),
        inFoot: middlesOf(".desk > footer button"),
      };
    });
    assert.equal(details.length, 1);
    assert.ok(Math.abs((details[0] ?? 0) - (title[0] ?? 0)) <= 1, "beside its title");
    assert.ok(Math.abs((details[0] ?? 0) - (sign[0] ?? 0)) <= 1, "on one line with the sign");
    assert.ok(Math.max(...inFoot) - Math.min(...inFoot) <= 1, inFoot.join());
    await person.click(".request .collapse");
    await person.seesKey("Ask a question");
  });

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
    const [kinds, approve, changes] = keys.map(({ top, bottom }) => (top + bottom) / 2);
    assert.ok(approve === changes && Math.abs(Number(kinds) - Number(approve)) < 4, "one row");
  });

  test("its keys stay in one row with up to 99 comments", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    await commentOnRow(stage, "Wider");
    await stage.person.press("Add");
    await stage.person.seesNoLonger("Send now");
    assert.deepEqual(await countsIn(stage), ["Details1"]);
    const middles = await stage.person.look((root) => {
      root.querySelector(".request-foot .count-badge")?.replaceChildren("99");
      return [...root.querySelectorAll(".desk > footer button")]
        .filter((one) => one.checkVisibility())
        .map((one) => one.getBoundingClientRect())
        .map(({ top, bottom }) => (top + bottom) / 2);
    });
    assert.ok(middles.length > 2 && Math.max(...middles) - Math.min(...middles) <= 1, `${middles}`);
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

    await person.pressSlowly("Details");
    assert.deepEqual(await unseen(stage, ["The new start screen", "Ask a question"]), []);
    await person.seesNoKey("Skip");
    await person.seesNoKey("Back");
    await person.pressSlowly("Details");

    await commentOnRow(stage, "Too dark");
    await person.pressSlowly("Add");
    await person.seesKey("Send all");
    assert.deepEqual(await countsIn(stage), ["1"]);
    await person.press("Send all");
    await person.seesNoKey("Send all");
  });

  test("details open at 200 % and hide neither question nor options", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose", {}, { width: 640, height: 400 });
    const always = ["Which layout", "Table", "Cards", "Board", "Details", "Next"];
    assert.deepEqual(await unseen(stage, always), []);
    await stage.person.press("Details");
    assert.deepEqual(await unseen(stage, [...always, "Settings", "Position"]), []);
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
    await person.press("Position");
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

  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`at ${size.width} px it says once that there is a draft`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "approve", atRow, size);
      const { person, page } = stage;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const before = await boxes(stage);
      await commentOnRow(stage, "Too dark");
      await person.pressSlowly("Add");
      await person.seesNoKey("Send now");
      assert.deepEqual(await countsIn(stage), ["Details1"]);
      const after = await boxes(stage);
      assert.equal(after.panel.height, before.panel.height);
      assert.deepEqual(await unseen(stage, ["Details", "Send", "Approve"]), []);
    });
  }

  test("the details lead to a draft", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person, page } = stage;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await commentOnRow(stage, "Too dark");
    await person.pressSlowly("Add");
    await person.seesNoKey("Send now");
    await person.pressSlowly("Details");
    await person.click(".thread");
    await person.seesKey("Send now");
    assert.equal(await person.words("Comment"), "Too dark");
    assert.deepEqual(await unseen(stage, ["Approve"]), []);
  });

  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(
      `at ${size.width} px each window leaves its key and the way back in view`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const stage = await asked(cleanUp, "approve", atRow, size);
        const { person, page } = stage;
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await person.pressSlowly("Details");
        for (const [part, way] of [
          ["Tool lock", ["Settings"]],
          ["Customize theme", ["Settings", "Themes"]],
        ] as const) {
          const goThere = async (): Promise<void> => {
            for (const key of way) {
              await person.pressSlowly(key);
            }
          };
          await goThere();
          await person.sees(part);
          assert.deepEqual(await unseen(stage, ["Settings", "Details"]), [], part);
          assert.equal(await person.focused(), "Settings");
          await page.keyboard.press("Escape");
          await person.seesNoLonger(part);
          await person.sees("Ask a question");
          await goThere();
          await person.sees(part);
          await person.pressSlowly("Details");
          await person.seesNoLonger(part);
          await person.pressSlowly("Details");
          await person.sees("Ask a question");
        }
      },
    );
  }

  test("after Close by key, the first press shows the answers again", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "approve", atRow);
    const thanks = "Sent. Thank you.";
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.pressSlowly("Approve");
    await person.pressSlowly("Send");
    await person.sees(thanks);
    await person.pressByKeyboard("Close");
    await person.seesNoLonger(thanks);
    await person.seesKey("Show my answers");
    await page.waitForTimeout(600);
    await person.pressSlowly("Show my answers");
    const shown = (): Promise<boolean> =>
      person.look((root) => root.querySelector(".desk")?.hasAttribute("data-small") === true);
    assert.equal(await valueAtLast(shown, true), true, "the answers stand there again");
  });

  test("what was sent is put away, found again, and back with a reply", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person, page, ask } = stage;
    const thanks = "Sent. Thank you.";
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.pressSlowly("Approve");
    await person.pressSlowly("Send");
    await person.sees(thanks);
    await person.pressSlowly("Close");
    await person.seesNoLonger(thanks);
    await person.seesKey("Collapse");
    const isSmall = (root: ShadowRoot) => root.querySelector(".desk")?.hasAttribute("data-small");
    assert.equal(await person.look(isSmall), false);

    await page.reload();
    await person.seesKey("Show my answers");
    await person.seesNoLonger(thanks);
    await person.pressSlowly("Show my answers");
    await person.sees(thanks);
    await person.pressSlowly("Close");
    await person.seesNoLonger(thanks);

    const answers = [{ question: "sign-off", answer: "approve" }];
    assert.deepEqual(await responsesTo(stage), [
      { request: "start-screen-2", isFinished: true, answers },
    ]);
    const text = "It goes out today";
    await ask({ word: "reply", replies: [{ comment: "start-screen-2", status: "done", text }] });
    await person.sees(text);
    await person.sees(thanks);
  });

  test("the details keep their width and the place of their title", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person } = stage;
    await commentOnRow(stage, "Too dark");
    await person.press("Add");
    await person.press("Details");
    const placesOf = (...selectors: string[]) =>
      person.look(
        (root, all) =>
          all.map((one) => {
            const { left, right, top, height } =
              root.querySelector(one)?.getBoundingClientRect() ?? new DOMRect();
            return { left, right, middle: top + height / 2 };
          }),
        selectors,
      );
    const [details, filters] = await placesOf(".request-rest", ".filters");
    assert.ok(Math.abs(Number(details?.right) - Number(filters?.right)) < 1, "one right edge");
    await person.click(".thread");
    await person.seesKey("Send now");
    const [title, name, keys] = await placesOf(".request-title", ".request-name", ".desk .keys");
    assert.equal(name?.left, title?.left);
    assert.ok(Math.abs(Number(name?.middle) - Number(keys?.middle)) < 4, "one row");
  });

  test("Details never comes to the place of a key that was pressed", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose");
    const { person, ask } = stage;
    const details = async () => (await boxes(stage)).keys.at(-1);
    const placeOf = (selector: string) =>
      person.look((root, wanted) => {
        const key = [...root.querySelectorAll(wanted)].find((one) => one.checkVisibility());
        const { left = 0, top = 0, bottom = 0 } = key?.getBoundingClientRect() ?? {};
        return { left, top, bottom };
      }, selector);
    const isApart = async (pressed: Awaited<ReturnType<typeof placeOf>>): Promise<boolean> => {
      const { top = 0, bottom = 0 } = (await details()) ?? {};
      return bottom > 0 && (bottom <= pressed.top || top >= pressed.bottom);
    };
    await person.press("Cards");
    await person.press("Next");
    await person.press("Keep 12 px");
    const before = await details();
    await person.press("Next");
    await person.sees("Check before you send");
    assert.deepEqual(await details(), before);
    const sendsAll = await placeOf(".request-core > .button");
    await person.press("Send 2 answers");
    await person.sees("Sent. Thank you.");
    assert.ok(await isApart(sendsAll));

    await ask({ word: "request", request: request("approve", atRow) });
    await person.press("Approve");
    const sends = await placeOf(".request-foot > .button");
    await person.press("Send");
    await person.sees("Sent. Thank you.");
    assert.ok(await isApart(sends));
  });
});

import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { asked, atRow, attribute, request, responsesTo } from "./fixtures/asked.ts";
import { inBrowser, type Stage } from "./fixtures/callouts.ts";
import { longerThanAnyWait } from "./fixtures/tooltip.ts";
import { lastValue, valueAtLast } from "./fixtures/value-at-last.ts";

const focusInWindow = ({ person }: Pick<Stage, "person">) =>
  person.look((root) => {
    const one = root.activeElement;
    if (!one?.closest(".request")) {
      return { name: "", hasRing: true, isCovered: false };
    }
    const key = one.classList.contains("unseen") ? (one.closest("label") ?? one) : one;
    const { x, y, width, height } = key.getBoundingClientRect();
    const seen = root.elementFromPoint(x + width / 2, y + height / 2);
    return {
      name: one.ariaLabel ?? key.textContent ?? "",
      hasRing: getComputedStyle(key).outlineStyle === "solid",
      isCovered: !(seen && (key.contains(seen) || seen.contains(key))),
    };
  });

suite("a request with the keyboard alone", { concurrency: 3 }, () => {
  test("a person chooses, goes back, checks and sends", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose");
    const { person, page } = stage;
    const { keyboard } = page;
    const enter = async (name: string): Promise<void> => {
      await person.goToKey(name);
      await keyboard.press("Enter");
    };
    await person.goToKey("Details");
    await keyboard.press("2");
    await enter("Next");
    await person.sees("Set the space until it feels right.");
    await enter("Details");
    await keyboard.press("Escape");
    await person.seesNoKey("Back");
    assert.equal(await person.focused(), "Details");
    await enter("Details");
    await enter("Back");
    await person.sees("Which layout should this page use?");
    await enter("Next");
    await enter("Keep 12 px");
    await enter("Next");
    await person.sees("Check before you send");
    await enter("Send 2 answers");
    await person.sees("Sent. Thank you.");
    assert.equal(await person.focused(), "Sent. Thank you.");
    assert.equal((await responsesTo(stage)).length, 1);
  });

  test("no help stands over the choices of a request that comes later", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page, ask } = await asked(cleanUp, "approve", atRow);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.goToKey("Details");
    await page.keyboard.press("Shift");
    await ask({ word: "request", request: request("choose", {}) });
    await person.sees("Which layout should this page use?");
    assert.equal(await person.focused(), "Which layout should this page use?");
    await page.waitForTimeout(longerThanAnyWait);
    const help = await person.look((root) => root.querySelector(".tip:popover-open")?.textContent);
    await person.pressSlowly("Board");
    const layout = await lastValue(() => attribute(page, "data-control-layout"), "board");
    assert.deepEqual({ help, layout }, { help: undefined, layout: "board" });
  });

  test("the space bar chooses an option that is shown as a key", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "approve", atRow);
    await person.goToKey("Point");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Space");
    await person.sees('"Request changes" needs');
    const chosen = await person.look((root) => root.querySelectorAll(".choices :checked").length);
    assert.equal(chosen, 1);
  });

  test("a place on the page is pointed at with the arrow keys", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page, ask } = await asked(cleanUp, "guide", {
      steps: [{ id: "end", questions: [{ id: "where", question: "Where?", kind: "mark" }] }],
    });
    await person.goToKey("Point at it");
    await page.keyboard.press("Enter");
    await person.mayMark();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await person.sees("Add");
    await person.write("Here");
    await page.keyboard.press("Enter");
    await person.sees('Goes out with "Send": 1 answer and 1 comment.');
    const draftCount = async () => (await ask({ word: "comments" })).draftCount;
    assert.equal(await valueAtLast(draftCount, 2), 2, "the comment and the answer");
  });

  for (const name of ["choose", "approve", "guide"] as const) {
    test(
      `each focus of "${name}" is in view at 200 % with the details open`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const changes = name === "approve" ? atRow : {};
        const stage = await asked(cleanUp, name, changes, { width: 640, height: 400 });
        await stage.person.press("Details");
        const visited = new Set<string>();
        for (let presses = 0; presses < 40; presses++) {
          await stage.page.keyboard.press("Tab");
          const { name: at, hasRing, isCovered } = await focusInWindow(stage);
          assert.ok(hasRing, `${at} has a ring`);
          assert.ok(!isCovered, `${at} is in view`);
          visited.add(at);
        }
        assert.ok(visited.size > 4);
      },
    );
  }
});

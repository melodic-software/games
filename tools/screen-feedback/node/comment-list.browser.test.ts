import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Person } from "./fixtures/person.ts";
import { cards, comment, inBrowser, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const focusedRow = (person: Person): Promise<string | undefined> =>
  person.look((root) => root.activeElement?.closest("li")?.querySelector(".number")?.textContent);

suite("the list of comments", () => {
  test("a row keeps the focus and a click while the agent replies", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    await comment(page, person, "#north");
    await comment(page, person, "#south");
    await person.press("Send all");
    const [{ id }] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: id });
    await person.seesNoLonger("Unread");
    const reply = async (to: string, text: string): Promise<void> => {
      await ask({ word: "reply", replies: [{ comment: to, status: "question", text }] });
      await person.sees(text);
    };

    await person.goToKey("1");
    await reply("c2", "Which one?");
    assert.equal(await focusedRow(person), "1");
    await reply("c1", "How large?");
    assert.equal(await focusedRow(person), "1", "also when its own row has changed");

    const at = await person.look((root) => {
      const { x = 0, y = 0 } = root.querySelector(".thread")?.getBoundingClientRect() ?? {};
      return { x: x + 30, y: y + 10 };
    });
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await reply("c2", "Or both?");
    await page.mouse.up();
    await person.seesKey("Close");
  });

  test("a row shows the newest reply, also when it is the person's own", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    await comment(page, person, "#north");
    await person.press("Send all");
    const [{ id }] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: id });
    await person.seesNoLonger("Unread");
    const shown = (): Promise<string | undefined> =>
      person.look((root) =>
        root.querySelector(".thread .excerpt")?.textContent?.replaceAll(/\p{Bidi_Control}/gu, ""),
      );
    const answer = (status: "question" | "done", text: string) =>
      ask({ word: "reply", replies: [{ comment: "c1", status, text }] });

    await answer("question", "The number, or the unit?");
    assert.equal(await valueAtLast(shown, "The number, or the unit?"), "The number, or the unit?");
    await person.press("1");
    await person.write("The unit");
    await person.press("Add");
    assert.equal(await valueAtLast(shown, "You: The unit"), "You: The unit");

    await person.press("Send all");
    const [reply] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: reply.id });
    await answer("done", "It says kg now");
    await person.press("Done");
    assert.equal(await valueAtLast(shown, "It says kg now"), "It says kg now");
  });

  test("a comment of another address has no key to its place", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    await comment(page, person, "#north");
    const countKeys = (): Promise<number> =>
      person.look((root) => root.querySelectorAll(".thread-row button:not(.thread)").length);
    assert.equal(await valueAtLast(countKeys, 1), 1);
    await page.evaluate(() => history.pushState(null, "", "/elsewhere"));
    assert.equal(await valueAtLast(countKeys, 0), 0);
    await page.evaluate(() => history.back());
    assert.equal(await valueAtLast(countKeys, 1), 1);
  });
});

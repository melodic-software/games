import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { asked, atRow, attribute, commentOnRow, request, responsesTo } from "./fixtures/asked.ts";
import { inBrowser } from "./fixtures/callouts.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const title = "Layout of the parcel page";

suite("a request that ends before its answers are sent", { concurrency: 4 }, () => {
  test("begun answers to a withdrawn request are listed, and still go out", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose");
    const { person, page, ask } = stage;
    const layout = (): Promise<string | null> => attribute(page, "data-control-layout");
    await person.press("Cards");
    assert.equal(await valueAtLast(layout, "cards"), "cards");
    const { withdrawn } = await ask({ word: "withdraw", request: "cards-1" });
    assert.equal(withdrawn, "cards-1");
    await person.sees(`The agent has withdrawn the request "${title}".`);
    await person.sees("Your answers are not sent:");
    await person.sees("Cards");
    assert.equal(await valueAtLast(layout, null), null, "the page is as it was before");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.pressSlowly("Send earlier answers");
    await person.seesNoLonger("The agent has withdrawn");
    assert.deepEqual(await responsesTo(stage), [
      { request: "cards-1", isFinished: false, answers: [{ question: "layout", answer: "cards" }] },
    ]);
  });

  test("a withdrawn request without answers leaves a message that closes", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, ask } = await asked(cleanUp, "choose");
    await assert.rejects(
      ask({ word: "withdraw", request: "cards-2" }),
      /There is no request cards-2/,
    );
    await ask({ word: "withdraw", request: "cards-1" });
    await person.sees(`The agent has withdrawn the request "${title}".`);
    await person.seesNoKey("Send earlier answers");
    await person.press("Close");
    await person.seesNoLonger("The agent has withdrawn");
  });

  test("words begun for a replaced request are neither lost nor mixed in", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose");
    const { person, ask } = stage;
    await person.press("Details");
    await person.press("Something else, or a few words more");
    await person.write("Both of them");
    await ask({ word: "request", request: request("choose", { id: "cards-2", title: "Again" }) });
    await person.sees(`A newer request has taken the place of "${title}".`);
    await stage.page.keyboard.type("2");
    await person.press("Details");
    await person.sees('"Both of them"');
    const chosen = await person.look((root) => root.querySelectorAll(".request :checked").length);
    assert.equal(chosen, 0, "what was typed for the old request chooses nothing in the new one");
    await person.press("Delete earlier answers");
    await person.seesNoLonger("A newer request has taken");
    await stage.page.reload();
    await person.sees("Which layout should this page use?");
    await person.seesNoLonger("A newer request has taken");
  });

  test(
    "earlier answers are told once, and wait apart from the new question",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "choose");
      const { person, page, ask } = stage;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await person.press("Cards");
      await valueAtLast(() => attribute(page, "data-control-layout"), "cards");
      await ask({ word: "request", request: request("approve", atRow) });
      const hint = "Your answers to it are in the details, not sent.";
      await person.sees(hint);
      await person.seesNoKey("Send earlier answers");
      await person.pressSlowly("Approve");
      await person.seesNoLonger(hint);

      await person.pressSlowly("Details");
      await person.seesKey("Send earlier answers");
      const [lastOfNew = 0, firstOfOld = 0] = await person.look((root) => [
        root.querySelector(".request-keys")?.getBoundingClientRect().bottom,
        root.querySelector(".request-aside .told")?.getBoundingClientRect().top,
      ]);
      assert.ok(lastOfNew < firstOfOld, "below all that is about the new question");
      await person.pressSlowly("Details");
      await person.seesNoKey("Send earlier answers");

      await person.pressSlowly("Send");
      await person.sees("Sent. Thank you.");
      await person.pressSlowly("Send earlier answers");
      await person.seesNoLonger("A newer request has taken");
      const sent = (await responsesTo(stage)) as { readonly request: string }[];
      assert.deepEqual(
        new Set(sent.map((one) => one.request)),
        new Set(["cards-1", "start-screen-2"]),
      );
    },
  );

  test("a replaced request in which all was skipped leaves no message", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose");
    const { person, page, ask } = stage;
    await person.press("Details");
    await person.press("Skip");
    await person.sees("2/2");
    await ask({ word: "request", request: request("approve", atRow) });
    await person.seesKey("Approve");
    await person.press("Details");
    await person.seesKey("Ask a question");
    await person.seesNoKey("Send earlier answers");
    await page.reload();
    await person.seesKey("Approve");
    const isTold = await person.look((root) =>
      [...root.querySelectorAll(".sure, .told")].some(
        (one) => one.checkVisibility() && one.textContent.includes("A newer request has taken"),
      ),
    );
    assert.equal(isTold, false);
  });

  test("clearing the history names the answers that it deletes", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose");
    const { person, ask } = stage;
    await commentOnRow(stage, "Too dark");
    await person.press("Send now");
    await responsesTo(stage);
    await person.press("Cards");
    await valueAtLast(() => attribute(stage.page, "data-control-layout"), "cards");
    await assert.rejects(
      ask({ word: "clear" }),
      /cards-1/,
      "the agent learns what stands in the way",
    );
    await person.press("Details");
    await person.press("Settings");
    await person.press("Clear history");
    await person.sees(`What you have not sent for "${title}" goes too.`);
    await person.press("Delete");
    await person.seesNoLonger("Which layout should this page use?");
    await ask({ word: "clear" });
  });
});

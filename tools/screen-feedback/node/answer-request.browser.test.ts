import assert from "node:assert/strict";
import { suite, test } from "node:test";

import {
  asked,
  atRow,
  attribute,
  commentOnRow,
  firstQuestion,
  request,
  responsesTo,
} from "./fixtures/asked.ts";
import { inBrowser, stageAt } from "./fixtures/callouts.ts";
import type { Person } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const receipt = (person: Person): Promise<(string | null | undefined)[]> =>
  person.look((root) => {
    const line = root.querySelector<HTMLElement>(".request-about");
    return [line?.textContent, line?.title];
  });

suite("answers to a request", { concurrency: 4 }, () => {
  test(
    "a person approves with two deliberate acts, and the agent hears it",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "approve", atRow);
      const { person, page } = stage;
      await person.sees("All checks pass.");
      await person.press("Send");
      await person.sees("Choose one.");
      await person.press("Approve");
      await person.sees('Goes out with "Send": "Approve".');
      const hasRing = await person.look((root) => root.activeElement?.matches(":focus-visible"));
      assert.equal(hasRing, false, "only the keyboard shows where the focus is");
      assert.equal(await attribute(page, "data-control-look"), "now");
      await person.press("Send");
      await person.sees("Sent. Thank you.");
      assert.deepEqual(await receipt(person), ["", ""], "nobody has read it yet");
      assert.deepEqual(await responsesTo(stage), [
        {
          request: "start-screen-2",
          isFinished: true,
          answers: [{ question: "sign-off", answer: "approve" }],
        },
      ]);
      const read = ["Read", "The agent has read it."];
      assert.deepEqual(await valueAtLast(() => receipt(person), read), read);
    },
  );

  test(
    "what needs words opens their field, and withdrawn answers can be sent again",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "approve", atRow);
      const { person } = stage;
      await person.press("Request changes");
      await person.press("Send");
      assert.equal(await person.focused(), "In your own words");
      await person.write("The title is too large");
      await person.sees('"Request changes" with your words');
      await person.press("Send");
      await person.press("Withdraw my answers");
      await person.sees("Is it good to merge?");
      await person.press("Send");
      await person.sees("Sent. Thank you.");
      const answers = [
        { question: "sign-off", answer: "request-changes", text: "The title is too large" },
      ];
      const heard = await responsesTo(stage);
      assert.deepEqual(heard.at(-1), { request: "start-screen-2", isFinished: true, answers });
    },
  );

  test(
    "a choice and a tuned value show on the page, and are read before they go out",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "choose");
      const { person, page } = stage;
      await person.press("Next");
      await person.sees("Choose one.");
      await person.press("Cards");
      assert.equal(
        await valueAtLast(() => attribute(page, "data-control-layout"), "cards"),
        "cards",
      );
      await person.press("Next");
      await person.sees("Set the space until it feels right.");
      await person.press("Keep 12 px");
      await person.press("Next");
      await person.sees("Check before you send");
      await person.sees("Keep 12 px");
      await person.press("Change: Which layout should this page use?");
      await person.press("Board");
      await person.press("Next");
      await person.press("Send 2 answers");
      await person.sees("Sent. Thank you.");
      assert.deepEqual(await responsesTo(stage), [
        {
          request: "cards-1",
          isFinished: true,
          answers: [
            { question: "layout", answer: "board" },
            { tuned: [{ value: "gap", from: 12, to: 12 }] },
          ],
        },
      ]);
    },
  );

  test("a space stands between the name of a draft and its words", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "approve", atRow);
    await person.press("Details");
    await person.press("Ask a question");
    await person.write("Which button?");
    await page.keyboard.press("Enter");
    const rows = (): Promise<string[]> =>
      person.look((root) =>
        [...root.querySelectorAll(".request .said li > span")].map((one) => one.textContent),
      );
    const draft = ["Draft Which button?"];
    assert.deepEqual(await valueAtLast(rows, draft), draft);
  });

  test("What a request asked for stood over the next request.", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, ask } = await asked(cleanUp, "approve", atRow);
    const hint = (): Promise<string> =>
      person.look((root) => root.querySelector(".desk .told")?.textContent ?? "");
    for (const [key, name] of [
      ["Send", "choose"],
      ["Next", "guide"],
      ["Next", "approve"],
    ] as const) {
      await person.press(key);
      assert.equal(await valueAtLast(async () => (await hint()) !== "", true), true, key);
      const next = request(name, name === "approve" ? atRow : {});
      await ask({ word: "request", request: next });
      await person.sees(firstQuestion(next));
      assert.equal(await valueAtLast(hint, ""), "", name);
    }
  });

  test("a value that is kept is as dark as a choice that is made", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "choose");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.pressSlowly("Cards");
    await person.pressSlowly("Next");
    await person.seesKey("Keep 12 px");
    const isDark = (): Promise<boolean> =>
      person.look((root) => {
        const [keep, name] = [".tune > .button", ".tune h3"].map((one) => root.querySelector(one));
        return Boolean(
          keep && name && getComputedStyle(keep).backgroundColor === getComputedStyle(name).color,
        );
      });
    assert.equal(await isDark(), false);
    await person.pressSlowly("Keep 12 px");
    assert.equal(await valueAtLast(isDark, true), true);

    await page.emulateMedia({ forcedColors: "active" });
    const isLit = (): Promise<boolean> =>
      person.look((root) => {
        const probe = root.appendChild(document.createElement("i"));
        probe.style.cssText = "forced-color-adjust: none; background: Highlight";
        const highlight = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const keep = root.querySelector(".tune > .button");
        return keep !== null && getComputedStyle(keep).backgroundColor === highlight;
      });
    assert.equal(await valueAtLast(isLit, true), true);
  });

  test("a tuned number and a tuned choice show at once and go out", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const step = { id: "space", text: "Set the page.", tunes: ["gap", "layout"] };
    const stage = await stageAt(cleanUp, "/bays");
    const { person, page } = stage;
    await stage.ask({ word: "request", request: request("choose", { steps: [step] }) });
    await person.sees("12 px");
    await person.look((root) => root.querySelector<HTMLElement>(".slide [role='slider']")?.focus());
    await page.keyboard.press("ArrowRight");
    await person.sees("14 px");
    await person.press("Cards");
    const shown = (): Promise<(string | null)[]> =>
      page.evaluate(() => {
        const { style } = document.documentElement;
        const layout = document.documentElement.getAttribute("data-control-layout");
        return [style.getPropertyValue("--card-gap"), layout];
      });
    assert.deepEqual(await valueAtLast(shown, ["14px", "cards"]), ["14px", "cards"]);
    await person.press("Send");
    await person.sees("Sent. Thank you.");
    const [heard] = (await responsesTo(stage)) as { answers: unknown }[];
    assert.deepEqual(heard?.answers, [
      {
        tuned: [
          { value: "gap", from: 12, to: 14 },
          { value: "layout", from: "table", to: "cards" },
        ],
      },
    ]);
  });

  test("answers in progress are there again after a reload", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "choose");
    await person.press("Cards");
    await person.press("Next");
    await person.sees("Set the space until it feels right.");
    await page.reload();
    await person.sees("Set the space until it feels right.");
    assert.equal(await attribute(page, "data-control-layout"), "cards");
  });

  test("a comment made in a step answers its question", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person } = stage;
    await person.press("Request changes");
    await commentOnRow(stage, "Too dark");
    await person.sees('Goes out with "Send": "Request changes" and 1 comment.');
    await person.press("Send");
    await person.sees("Sent. Thank you.");
    const [heard] = (await responsesTo(stage)) as { answers: unknown }[];
    assert.deepEqual(heard?.answers, [
      { question: "sign-off", answer: "request-changes", comments: ["c1"] },
    ]);
  });

  test("a comment says of which kind it is", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose");
    const { person, ask } = stage;
    await commentOnRow(stage, "Too dark");
    await person.press("Change");
    await person.press("Send now");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    assert.deepEqual([comments[0].kind, comments[0].text], ["change", "Too dark"]);
  });

  test(
    "a question goes out before the answer, and the answer to it is seen",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "approve", atRow);
      const { person, ask } = stage;
      await person.press("Details");
      await person.press("Ask a question");
      await person.write("Which button?");
      await person.press("Send now");
      assert.deepEqual(await responsesTo(stage), [
        { request: "start-screen-2", step: "look", question: "Which button?" },
      ]);
      const text = "The one below the title";
      const comment = "start-screen-2";
      await ask({ word: "reply", replies: [{ comment, status: "done", text }] });
      await person.sees("Your question Which button?");
      await person.sees(`Agent ${text}`);
      await person.press("Approve");
      await person.sees("Goes out with");
    },
  );

  test("the page before the change shows while B is held", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "approve", atRow);
    const look = (): Promise<string | null> => attribute(page, "data-control-look");
    await person.press("Before");
    assert.equal(await valueAtLast(look, "before"), "before");
    await person.press("Now");
    assert.equal(await valueAtLast(look, "now"), "now");
    await person.goToKey("Details");
    await page.keyboard.down("b");
    assert.equal(await valueAtLast(look, "before"), "before");
    await page.keyboard.up("b");
    assert.equal(await valueAtLast(look, "now"), "now");
  });

  test("every control of the window says what it does", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, ask } = await asked(cleanUp, "guide");
    const silent = (): Promise<string[]> =>
      person.look((root) =>
        [
          ...root.querySelectorAll<HTMLElement>(
            ".request :is(button, a, label, textarea, [role='slider'], input:not(.unseen))",
          ),
        ]
          .filter((one) => !one.closest(":is([title]:not([title='']), [aria-description])"))
          .map((one) => one.outerHTML),
      );
    await person.press("Details");
    assert.deepEqual(await silent(), []);
    for (const name of ["approve", "choose"] as const) {
      const next = request(name, { id: `next-${name}` });
      await ask({ word: "request", request: next });
      await person.sees(next.steps[0]?.questions?.[0]?.question ?? "");
      await person.press("Details");
      assert.deepEqual(await silent(), []);
    }
    await person.press("Skip");
    await person.sees("Set the space until it feels right.");
    assert.deepEqual(await silent(), []);
  });

  test("a slow press chooses and goes on, also with motion", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await asked(cleanUp, "choose");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await person.pressSlowly("Details");
    await person.sees("Ask a question");
    await person.pressSlowly("Details");
    await person.pressSlowly("Cards");
    assert.equal(await attribute(page, "data-control-layout"), "cards");
    await person.pressSlowly("Next");
    await person.sees("Set the space until it feels right.");
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { agentWith, asksToStay, drivenAt, marked, runOn } from "./fixtures/acceptance.ts";
import { openWholeLoop } from "./fixtures/loop.ts";

const unbroken = "pneumonoultramicroscopic".repeat(12);
const many = "Every bed should say when it had water last, and who gave it. ".repeat(40);

test("off the planned path", { timeout: 900_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "off-path", "/acceptance/plants");
  const { page, person, step, press, on, hit, draw, write, note, has } = run;
  const { keyboard, mouse } = page;
  const mark = async (selector: string): Promise<void> => {
    await page.evaluate(() => scrollTo(0, 0));
    await press("Point");
    await person.mayMark();
    await hit(await on(selector));
    await person.sees("Add");
  };
  const listed = run.rows;
  await step("Add without words", async () => {
    await mark("#new");
    await press("Add");
  });
  await step("Enter twice without words", async () => {
    await keyboard.press("Enter");
    await keyboard.press("Enter");
    await listed("after Add without words");
  });
  await step("only spaces", async () => {
    await write("    ");
    await keyboard.press("Enter");
    await listed("after only spaces");
  });
  await step("closed without words", async () => {
    await mark("#about");
    await press("Close");
    await listed("after Close without words");
  });
  await step("marked twice in a row without writing", async () => {
    await mark("#title");
    await mark("#help");
    await listed("after two marks without words");
  });
  await step("one long word", async () => {
    await write(unbroken);
  });
  await step("one long word added", async () => {
    await press("Add");
    await listed("with one long word");
  });
  await step("a long address pasted", async () => {
    await mark("#bed-7");
    await keyboard.insertText(
      "See https://example.com/greenhouse/beds/lavender/history?from=2026-01-01&to=2026-12-31&view=table&columns=name,place,last-water,given-by#row-27",
    );
  });
  await step("a long address added", () => press("Add"));
  await step("many words pasted", async () => {
    await mark("#bed-2");
    await keyboard.insertText(many);
  });
  await step("many words added", () => press("Add"));
  await step("other scripts and signs", async () => {
    await mark("#bed-3");
    await keyboard.insertText('שלום 水をやる 🌿 <b>not bold</b> & "quoted"');
    await press("Add");
  });
  await step("double click on Add", async () => {
    await mark("#bed-4");
    await write("Twice");
    const at = await person.look((root) => {
      const key = [...root.querySelectorAll<HTMLElement>(".editor footer button")].find((one) =>
        one.textContent.startsWith("Add"),
      );
      const { x, y } = key?.getBoundingClientRect() ?? new DOMRect();
      return { x: x + 12, y: y + 10 };
    });
    await mouse.dblclick(at.x, at.y);
    await listed("after a double click on Add");
  });
  await step("Escape while drawing", async () => {
    const a = await on("#bed-5", 0.1);
    await press("Pen");
    await person.mayMark();
    await mouse.move(a.x, a.y);
    await mouse.down();
    await mouse.move(a.x + 80, a.y + 30, { steps: 4 });
    await keyboard.press("Escape");
    await mouse.up();
  });
  await step("a tiny drawing", async () => {
    await keyboard.press("Escape");
    const a = await on("#bed-5", 0.1);
    await press("Arrow");
    await person.mayMark();
    await mouse.move(a.x, a.y);
    await mouse.down();
    await mouse.move(a.x + 3, a.y + 2);
    await mouse.up();
  });
  await step("a mark that begins at the edge", async () => {
    await keyboard.press("Escape");
    await keyboard.press("Escape");
    await draw("Rectangle", { x: 2, y: 2 }, { x: 330, y: 60 });
    await write("The head of the page");
  });
  await step("the window gets small while writing", () =>
    page.setViewportSize({ width: 560, height: 500 }),
  );
  await step("and large again", () => page.setViewportSize({ width: 1280, height: 800 }));
  await step("the page scrolls while writing", async () => {
    await mouse.move(500, 500);
    await mouse.wheel(0, 500);
  });
  await step("folded while writing", () => press("Collapse"));
  await step("unfolded while writing", () => press("Expand"));
  await step("deleted", async () => {
    await press("Delete");
    await listed("after Delete");
  });
  await step("undone by key", async () => {
    await keyboard.press("Control+Z");
    await listed("after Control+Z");
  });
  await step("typing in the page while the tool is open", async () => {
    await page.evaluate(() => scrollTo(0, 0));
    await keyboard.press("Escape");
    await keyboard.press("Escape");
    await page.click("#find");
    await write("fern");
    note(`In the field of the page: ${await page.inputValue("#find")}`);
  });
  await step("what was marked goes away", async () => {
    await page.evaluate(() => document.querySelector("#bed-2")?.remove());
    await listed("after the thing has gone");
  });
  await step("show a place that is gone", () => press("Show the place of comment 3"));
  await step("send all at last", async () => {
    await press("Send all");
    note(`The agent heard: ${JSON.stringify(await run.hears()).slice(0, 5000)}`);
  });
  await step("a very long reply with code", () =>
    run.replies([
      "c1",
      "question",
      `<b>no markup</b> Use grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); in /styles/very/long/path/${unbroken}.css\n\n1. First\n2. Second\n\n${many}`,
    ]),
  );
  await step("the long reply opened", () => press("1"));
  await step("a reply arrives while another is written", async () => {
    await write("Half an ans");
    await run.replies(["c2", "done", "Ready"]);
    await write("wer");
    note(
      `In the field: ${await person.words("Reply").catch((error: Error) => error.message.slice(0, 200))}`,
    );
  });
  await step("the page asks to be loaded while writing", async () => {
    await run.ask({ word: "reload" } as never);
    await page.waitForTimeout(700);
    note(
      `After reload of the agent, in the field: ${await person.words("Reply").catch((error: Error) => error.message.slice(0, 200))}`,
    );
  });
  await step("callouts of the agent", async () => {
    await run.ask({
      word: "callouts",
      callouts: [
        {
          selector: "#new",
          text: "This button is wider now.",
          recommendation: {
            verdict: "Keep it",
            evidence: [{ label: "Measurement", text: "144 px wide", links: [] }],
          },
        },
        { selector: "#end", text: "This part is below the window." },
        { selector: "#nowhere", text: "This one has no place." },
      ],
    } as never);
  });
  await step("a comment on a callout", async () => {
    await page.evaluate(() => scrollTo(0, 0));
    await press("Comment on callout A");
    await write("Agreed");
  });
  await step("about this tool", async () => {
    await press("Add");
    await press("Settings");
    await press("About this tool");
  });
  await step("a comment on the tool", async () => {
    const at = await person.look((root) => {
      const { x, y } =
        [...root.querySelectorAll<HTMLElement>("button")]
          .find((one) => one.textContent.startsWith("Send all"))
          ?.getBoundingClientRect() ?? new DOMRect();
      return { x: x + 10, y: y + 8 };
    });
    await hit(at);
  });
  await step("the session ends while writing", async () => {
    if (await has("Send now")) {
      await write("Too dark");
    }
    await run.ask({ word: "close" } as never);
    await page.waitForTimeout(1200);
    note(`The page after the end: closed ${page.isClosed()}`);
  });
  assert.deepEqual(run.failed(), []);
});

test("reload, close and a second window with an agent", { timeout: 400_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "come-back", "/acceptance/plants");
  const { page, person, step, press, on, hit, write, note, loop } = run;
  const field = async (from = person): Promise<string> =>
    from.words("Comment").catch((error: Error) => error.message.slice(0, 200));
  await step("half written", async () => {
    await press("Point");
    await person.mayMark();
    await hit(await on("#new"));
    await person.sees("Add");
    await write("Half a sent");
  });
  await step("loaded again in the middle", async () => {
    await page.reload();
    await page.waitForTimeout(900);
    note(`After the reload the field says: ${await field()}`);
  });
  await step("written on after the reload", async () => {
    await write("ence");
    note(`Typed without a click, the field says: ${await field()}`);
  });
  await step("left by a link and back", async () => {
    await page.evaluate(() => {
      location.href = "/acceptance/views";
    });
    await page.waitForTimeout(900);
    await run.shot("on the other page");
    await page.goBack();
    await page.waitForTimeout(900);
    note(`After Back the field says: ${await field()}`);
  });
  await page.close();
  const again = await loop.open("/acceptance/plants");
  await again.bringToFront();
  await again.waitForTimeout(1200);
  const next = await runOn(again, "come-back-opened");
  await next.step("opened again", async () =>
    next.note(`The field says: ${await field(next.person)}`),
  );
  await assert.rejects(loop.open("/acceptance/views"), /The person is writing/);
  await next.step("sent from the first page", async () => {
    await next.press("Send all");
    next.note(`The agent heard: ${JSON.stringify(await run.hears()).slice(0, 1800)}`);
  });
  const other = await loop.open("/acceptance/views");
  const second = await runOn(other, "come-back-second");
  await second.step("another page beside it", () => second.person.sees("Comments"));
  await second.step("a comment on the other page", async () => {
    await second.press("Point");
    await second.person.mayMark();
    await second.hit(await second.on("#fern"));
    await second.person.sees("Add");
    await second.write("From the second");
    await second.press("Add");
  });
  await second.step("sent from the second page", async () => {
    await second.press("Send all");
    second.note(`The agent heard: ${JSON.stringify(await run.hears()).slice(0, 1800)}`);
  });
  assert.deepEqual([...run.failed(), ...next.failed(), ...second.failed()], []);
});

test("the program of a driven window dies", { timeout: 300_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openWholeLoop(cleanUp);
  await loop.browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await loop.open("/acceptance/plants");
  const run = await runOn(page, "driven-dies");
  await run.step("written", async () => {
    await marked(run, "#new");
    await run.write("Before");
  });
  await run.step("the program is dead", async () => {
    await loop.kill();
    await run.write(" and after");
    await page.waitForTimeout(6000);
    run.note(`It asks to stay: ${await asksToStay(run)}`);
  });
  await run.step("sent without a program", () => run.press("Send now"));
  const again = await loop.open("/acceptance/plants");
  const next = await runOn(again, "driven-dies-again");
  await next.step("opened again", async () => {
    await again.waitForTimeout(1500);
    await next.rows("after it was opened again");
    next.note(
      `The field says: ${await next.person.words("Comment").catch((error: Error) => error.message.slice(0, 200))}`,
    );
  });
  await next.step("sent", async () => {
    if (await next.has("Send all")) {
      await next.press("Send all");
    }
    const batches = await agentWith(loop.ask).hears();
    next.note(`The agent heard: ${JSON.stringify(batches).slice(0, 700)}`);
  });
  assert.deepEqual([...run.failed(), ...next.failed()], []);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import type { BrowserContext, BrowserContextOptions } from "playwright-core";

import { agentWith, drivenAt, type Run, runOn } from "./fixtures/acceptance.ts";
import { serveHosted } from "./fixtures/hosted-site.ts";
import { openWholeLoop } from "./fixtures/loop.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

async function profileWith(
  cleanUp: AsyncDisposableStack,
  options: BrowserContextOptions = {},
): Promise<BrowserContext> {
  const browser =
    (await newProfile("chromium", cleanUp)).browser() ?? assert.fail("There is no browser.");
  const profile = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  cleanUp.defer(() => profile.close());
  return profile;
}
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
  await step("folded while writing", () => press("Fold"));
  await step("unfolded while writing", () => press("Unfold"));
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
  const other = await loop.open("/acceptance/views");
  const second = await runOn(other, "come-back-second");
  await second.step("another page beside it", () => second.person.sees("Offline"));
  await second.step("a comment on the other page", async () => {
    await second.press("Point");
    await second.person.mayMark();
    await second.hit(await second.on("#fern"));
    await second.person.sees("Add");
    await second.write("From the second");
    await second.press("Add");
  });
  await next.step("the first page after the second wrote", () => again.bringToFront());
  await next.step("sent from the first page", async () => {
    await next.press("Send all");
    next.note(`The agent heard: ${JSON.stringify(await run.hears()).slice(0, 1800)}`);
  });
  await second.step("the second page after the first has sent", () => other.bringToFront());
  assert.deepEqual([...run.failed(), ...next.failed(), ...second.failed()], []);
});

test("two tabs of a dev server", { timeout: 400_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask } = await serveWithTool(cleanUp);
  const profile = await profileWith(cleanUp);
  const [one, two] = [await profile.newPage(), await profile.newPage()];
  await one.goto(`${url}acceptance/plants`);
  await two.goto(`${url}acceptance/plants`);
  const first = await runOn(one, "tabs-first");
  const second = await runOn(two, "tabs-second");
  const agent = agentWith(ask as never);
  await one.bringToFront();
  await first.step("the first tab writes", async () => {
    await first.press("Point");
    await first.person.mayMark();
    await first.hit(await first.on("#new"));
    await first.person.sees("Add");
    await first.write("From the first tab");
  });
  await two.bringToFront();
  await second.step("what the second tab shows", async () => undefined);
  await second.step("the second tab opens the same comment", () => second.press("1"));
  await second.step("the second tab changes it", () => second.write(" and the second"));
  await one.bringToFront();
  await first.step("the first tab goes on", () => first.write(", once more"));
  await first.step("the first tab sends all", async () => {
    await first.press("Send all");
    first.note(`The agent heard: ${JSON.stringify(await agent.hears()).slice(0, 1800)}`);
  });
  await two.bringToFront();
  await second.step("the second tab afterwards", async () => undefined);
  await second.step("a reply in both tabs", async () => {
    await agent.replies(["c1", "question", "Which tab is right?"]);
    await second.person.sees("Which tab");
  });
  await one.bringToFront();
  await first.step("the reply in the first tab", () => first.person.sees("Which tab"));
  await first.step("the session stopped", async () => {
    await ask({ word: "close" });
    await first.person.sees("Disconnected");
  });
  await first.step("and is there again", () => first.person.seesNoLonger("Disconnected"));
  assert.deepEqual([...first.failed(), ...second.failed()], []);
});

type Away = { isAwayDuring(act: () => Promise<void>): Promise<void> };
const marked = async ({ page, press, person, hit, on }: Run, selector: string): Promise<void> => {
  await press("Point");
  await person.mayMark();
  await hit(await on(selector));
  await person.sees("Add");
  for (const end = Date.now() + 5000; Date.now() < end; await page.waitForTimeout(20)) {
    const isReady = await person.look((root) => {
      const field = root.activeElement;
      return (
        field instanceof HTMLTextAreaElement && !field.closest(".unseen") && field.value === ""
      );
    });
    if (isReady) {
      return;
    }
  }
  throw new Error("The empty field has no focus.");
};
const asksToStay = ({ page }: Run): Promise<boolean> =>
  page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));

test("the connection is lost and comes back", { timeout: 600_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const site = await serveWithTool(cleanUp);
  const { isAwayDuring } = site as typeof site & Away;
  const profile = await profileWith(cleanUp);
  const page = await profile.newPage();
  await page.goto(`${site.url}acceptance/plants`);
  const run = await runOn(page, "connection");
  const agent = agentWith(site.ask as never);
  const { step, write, press, person, note } = run;
  const heard = async (): Promise<void> => {
    const batches = (await agent.hears()) as unknown as { comments: { text: string }[] }[];
    note(
      `The agent heard: ${JSON.stringify(batches.map(({ comments }) => comments.map(({ text }) => text)))}`,
    );
  };
  for (const [at, away] of [400, 1500, 6000].entries()) {
    await step(`written before ${away} ms away`, async () => {
      await marked(run, `#bed-${at + 1}`);
      await write(`Before ${away}`);
    });
    await step(`away for ${away} ms`, () =>
      isAwayDuring(async () => {
        await write(" during");
        await page.waitForTimeout(away);
        await run.shot(`while it is away for ${away} ms`);
        note(`While away it asks to stay: ${await asksToStay(run)}`);
      }),
    );
    await step(`back after ${away} ms`, async () => {
      await person.seesNoLonger("Disconnected");
      await write(" after");
      await press("Send now");
      await page.waitForTimeout(1500);
      await heard();
      await run.rows(`after ${away} ms`);
    });
  }
  await step("a reply while the server is away", () =>
    isAwayDuring(async () => {
      await agent.replies(["c1", "question", "Did you see this?"]);
      await page.waitForTimeout(1200);
    }),
  );
  await step("the reply after the server is back", () => person.sees("Did you see this?"));
  await step("sent while the server is away", async () => {
    await marked(run, "#bed-4");
    await write("Sent into the void");
    await isAwayDuring(async () => {
      await page.waitForTimeout(300);
      await press("Send now");
      await page.waitForTimeout(3500);
      await run.shot("sent and still away");
    });
  });
  await step("what was sent has arrived", async () => {
    await person.seesNoLonger("Disconnected");
    await page.waitForTimeout(1500);
    await heard();
    await run.rows("after sending while away");
  });
  await step("the program hangs", async () => {
    site.signal("SIGSTOP");
    cleanUp.defer(() => site.signal("SIGCONT"));
    await marked(run, "#title");
    await write("Hanging words", 60);
    await run.shot("marked while the program hangs");
    await press("Send now");
    await page.waitForTimeout(6500);
  });
  await step("the program goes on", async () => {
    site.signal("SIGCONT");
    await person.seesNoLonger("Disconnected");
    await page.waitForTimeout(1500);
    await heard();
  });
  await step("loaded again while the program is killed", async () => {
    await marked(run, "#new");
    await write("Kept over a kill");
    site.signal("SIGKILL");
    await write(" and a reload");
    await page.waitForTimeout(200);
    await page.reload();
    await page.waitForTimeout(2500);
    await run.rows("after the kill and the reload");
  });
  assert.deepEqual(run.failed(), []);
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
    await next.press("Send all");
    const batches = await agentWith(loop.ask).hears();
    next.note(`The agent heard: ${JSON.stringify(batches).slice(0, 700)}`);
  });
  assert.deepEqual([...run.failed(), ...next.failed()], []);
});

test("seven tabs of one dev server", { timeout: 600_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask } = await serveWithTool(cleanUp);
  const profile = await profileWith(cleanUp);
  const agent = agentWith(ask as never);
  const tabs: Run[] = [];
  for (let at = 1; at <= 7; at += 1) {
    const page = await profile.newPage();
    await page.goto(`${url}acceptance/plants`);
    tabs.push(await runOn(page, `seven-tabs-${at}`, { looks: false }));
  }
  for (const [at, tab] of tabs.entries()) {
    await tab.page.bringToFront();
    await tab.step("written", async () => {
      await marked(tab, `#bed-${at + 1}`);
      await tab.write(`From tab ${at + 1}`);
      tab.note(`Words at risk: ${await asksToStay(tab)}`);
      await tab.press("Add");
    });
  }
  const first = tabs[0] ?? assert.fail("There is no tab.");
  await first.page.bringToFront();
  await first.step("all of them in the first", async () => {
    await first.page.waitForTimeout(800);
    await first.rows("in the first tab");
  });
  await first.step("sent from the first", async () => {
    await first.press("Send all");
    const batches = (await agent.hears()) as unknown as { comments: { text: string }[] }[];
    first.note(
      `The agent heard: ${JSON.stringify(batches.map(({ comments }) => comments.map(({ text }) => text)))}`,
    );
    await agent.replies(["c3", "question", "Which bed is this?"]);
  });
  for (const tab of tabs.slice(1)) {
    await tab.page.bringToFront();
    await tab.step("afterwards", async () => {
      await tab.page.waitForTimeout(500);
      await tab.rows("afterwards");
    });
  }
  await first.step("one tab loaded again", async () => {
    await first.page.bringToFront();
    const begun = Date.now();
    await first.page.reload();
    await first.person.sees("Which bed is this?");
    first.note(`Loaded again after ${Date.now() - begun} ms`);
  });
  assert.deepEqual(
    tabs.flatMap((tab) => tab.failed()),
    [],
  );
});

const devices: Readonly<Record<string, BrowserContextOptions>> = {
  "hosted-desktop": {},
  "hosted-dark": { colorScheme: "dark" },
  "hosted-phone": {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  },
  "hosted-phone-wide": { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true },
};
for (const [name, options] of Object.entries(devices)) {
  test(`a hosted page, ${name}`, { timeout: 500_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const isTouch = options.hasTouch === true;
    const site = await serveHosted(cleanUp);
    const profile = await profileWith(cleanUp, options);
    const page = await profile.newPage();
    await page.goto(`${site.url}/acceptance/plants`);
    const run = await runOn(page, name, { isTouch });
    const { person, step, press, hit, on, write, draw, note, has } = run;
    await step("before it is opened", async () => undefined);
    await step("opened", async () => {
      await press("Feedback");
      await page.waitForTimeout(1200);
    });
    await step("marked", async () => {
      await press("Point");
      await person.mayMark();
      await hit(await on("#new"));
      await person.sees("Add");
    });
    await step("written", () => write("Wider, please"));
    await step("added", () => press("Add"));
    await step("drawn", async () => {
      const a = await on("#title", 0.05);
      await draw("Rectangle", { x: a.x, y: a.y - 20 }, { x: a.x + 180, y: a.y + 20 });
      await write("Say for which week");
    });
    await step("loaded again with two that wait", async () => {
      await press("Add");
      await page.reload();
      await page.waitForTimeout(1500);
    });
    await step("the service refuses", async () => {
      site.service.faults.push("unauthorized");
      await press("Send all");
      await page.waitForTimeout(900);
    });
    await step("the service is slow", async () => {
      site.pace.milliseconds = 2500;
      await press((await has("Try again")) ? "Try again" : "Send all");
      await page.waitForTimeout(500);
    });
    await step("sent", async () => {
      await page.waitForTimeout(6000);
      site.pace.milliseconds = 0;
      const entries = site.service.entries.map(({ message, viewport, attachments = [] }) => [
        message,
        viewport,
        attachments.length,
      ]);
      note(`The service has ${entries.length}: ${JSON.stringify(entries).slice(0, 1500)}`);
    });
    await step("loaded again after sending", async () => {
      await page.reload();
      await page.waitForTimeout(1200);
    });
    await step("opened again", async () => {
      if (await has("Feedback")) {
        await press("Feedback");
        await page.waitForTimeout(900);
      }
    });
    await step("without a network", async () => {
      await press("Whole page");
      await person.sees("Add");
      await write("Written without a network");
      await profile.setOffline(true);
      await press("Send now");
      await page.waitForTimeout(1500);
    });
    await step("the network is back", async () => {
      await profile.setOffline(false);
      await page.waitForTimeout(2500);
      note(`The service has ${site.service.entries.length} now.`);
    });
    for (const [words, pause, selector] of [
      ["Typed as a person types", 90, "#about"],
      ["Typed very fast", 0, "#bed-1"],
    ] as const) {
      await step(`${words} and loaded again at once`, async () => {
        await press("Point");
        await person.mayMark();
        await hit(await on(selector));
        await person.sees("Add");
        await write(words, pause);
        await page.reload();
        await page.waitForTimeout(1500);
        note(`After the reload the tool is ${(await has("Feedback")) ? "closed" : "open"}`);
      });
      await step(`${words} and opened again`, async () => {
        if (await has("Feedback")) {
          await press("Feedback");
          await page.waitForTimeout(900);
        }
        if (await has("Unfold")) {
          await press("Unfold");
        }
        await run.rows(words);
      });
    }
    await step("a second tab", async () => {
      const other = await profile.newPage();
      await other.goto(page.url());
      const second = await runOn(other, `${name}-second`, { isTouch });
      await other.waitForTimeout(1500);
      await second.step("the second tab", async () => undefined);
      await page.bringToFront();
    });
    await step("settings", () => press("Settings"));
    await step("files", async () => {
      await page.keyboard.press("Escape");
      await press("Files");
    });
    assert.deepEqual(run.failed(), []);
  });
}

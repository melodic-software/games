import assert from "node:assert/strict";
import { test } from "node:test";

import type { BrowserContext, BrowserContextOptions } from "playwright-core";

import { agentWith, asksToStay, marked, type Run, runOn } from "./fixtures/acceptance.ts";
import { serveHosted } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const unfolded = async ({ has, press, note }: Run): Promise<void> => {
  if (await has("Unfold")) {
    note("It was folded.");
    await press("Unfold");
  }
};
type Away = { isAwayDuring(act: () => Promise<void>): Promise<void> };
async function profileWith(
  cleanUp: AsyncDisposableStack,
  kind: Kind,
  { isMobile, ...options }: BrowserContextOptions = {},
): Promise<BrowserContext> {
  const browser =
    (await newProfile(kind, cleanUp)).browser() ?? assert.fail("There is no browser.");
  const profile = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    ...options,
    ...(isMobile && kind !== "firefox" && { isMobile }),
  });
  cleanUp.defer(() => profile.close());
  if (kind !== "chromium") {
    await noteRoots(profile);
  }
  return profile;
}
const phone = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
};
const looks: Readonly<Record<string, BrowserContextOptions>> = {
  "1280-light": {},
  "1280-dark": { colorScheme: "dark" },
  "390-light": phone,
  "390-dark": { ...phone, colorScheme: "dark" },
};
for (const kind of kinds) {
  for (const [look, options] of Object.entries(looks)) {
    const group = `${kind}-${look}`;
    const isTouch = options.hasTouch === true;
    test(`${group}: a page of a dev server`, { timeout: 500_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url, ask } = await serveWithTool(cleanUp);
      const profile = await profileWith(cleanUp, kind, options);
      const page = await profile.newPage();
      await page.goto(`${url}acceptance/plants`);
      const run = await runOn(page, `${group}-dev`, { isTouch });
      const agent = agentWith(ask as never);
      const { person, step, press, on, hit, draw, write, note, has } = run;
      const { keyboard } = page;
      const heard = async (): Promise<void> =>
        note(`The agent heard: ${JSON.stringify(await agent.hears()).slice(0, 1800)}`);
      await step("before anything", () => page.waitForTimeout(900));
      await step("point is chosen", async () => {
        await press("Point");
        await person.mayMark();
      });
      if (!isTouch) {
        await step("a thing is under the pointer", async () => {
          const { x, y } = await on("#new");
          await page.mouse.move(x, y, { steps: 3 });
        });
      }
      await step("marked", async () => {
        await hit(await on("#new"));
        await person.sees("Add");
      });
      await step("written", () => write("Wider, please. It is hard to hit with gloves on."));
      await step("details open", () => press("Details"));
      await step("menu of pictures", async () => {
        await press("Details");
        if (await has("Take a screenshot")) {
          await press("Take a screenshot");
        } else {
          note("There is no key for a picture.");
        }
      });
      await step("added", async () => {
        await keyboard.press("Escape");
        await press("Add");
        await person.seesNoLonger("Send now");
      });
      for (const [tool, selector] of [
        ["Rectangle", "#bed-2"],
        ["Ellipse", "#title"],
        ["Arrow", "#bed-5"],
        ["Pen", "#about"],
      ] as const) {
        await step(tool, async () => {
          const a = await on(selector, 0.05);
          await draw(tool, { x: a.x, y: a.y - 14 }, { x: a.x + 180, y: a.y + 22 });
          await write(`With ${tool}`);
        });
        await step(`${tool} added`, () => press("Add"));
      }
      await step("whole page", async () => {
        await press("Whole page");
        await person.sees("Add");
        await write("Calm and clear");
      });
      await step("six wait", async () => {
        await press("Add");
        await person.seesNoLonger("Send now");
        if (await has("Unfold")) {
          await press("Unfold");
        }
      });
      await step("sent", async () => {
        await press("Send all");
        await person.seesNoLonger("Not sent");
        await heard();
      });
      await step("agent has replied", async () => {
        await agent.replies(
          ["c1", "question", "Should the other two buttons grow as well, or only this one?"],
          ["c2", "in-progress", "Asking the sensors"],
          ["c3", "done", "The title names the week now."],
          ["c4", "declined", "The row has to stay with its plant."],
        );
        await person.sees("Should the other two");
      });
      for (const list of ["Question", "Done", "All"]) {
        await step(`list ${list}`, () => press(list));
      }
      await step("conversation", () => press("1"));
      await step("reply written", () => write("Only this one."));
      await step("reply sent", async () => {
        await press("Send now");
        await page.waitForTimeout(600);
        await heard();
      });
      await step("change of sent words", async () => {
        await press("1");
        await press("Change");
      });
      await step("changed words sent", async () => {
        await write(" And rounder.");
        await press("Send now");
        await page.waitForTimeout(600);
        await heard();
      });
      await step("next comment", async () => {
        await press("2");
        await press("Next comment");
      });
      await step("withdrawn", () => press("Withdraw"));
      await step("conversation closed", async () => {
        if (await has("Close")) {
          await press("Close");
        }
      });
      await step("files", () => press("Files"));
      await step("sort menu", async () => {
        await press("Comments");
        await press("Sort");
      });
      await step("search finds one", async () => {
        await keyboard.press("Escape");
        await press("Search comments");
        await write("calm");
      });
      await step("marks hidden", async () => {
        await keyboard.press("ControlOrMeta+A");
        await keyboard.press("Backspace");
        await press("Show marks");
      });
      await step("marks back", () => press("Show marks"));
      await step("page scrolled", () => page.evaluate(() => scrollTo(0, 420)));
      await step("place shown from the list", () => press("Show the place of comment 1"));
      await step("loaded again", async () => {
        await page.reload();
        await page.waitForTimeout(1500);
        await run.rows("after the reload");
      });
      await step("stops of the keyboard", async () => {
        const stops: string[] = [];
        for (let at = 0; at < 24; at += 1) {
          await keyboard.press("Tab");
          stops.push((await person.focused()).replaceAll("\n", " ").slice(0, 30) || "page");
        }
        note(`Stops: ${stops.join(" > ")}`);
      });
      await step("settings", () => press("Settings"));
      await step("question before the history goes", () => press("Clear history"));
      assert.deepEqual(run.failed(), []);
    });
    test(`${group}: two tabs of a dev server`, { timeout: 400_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url, ask } = await serveWithTool(cleanUp);
      const profile = await profileWith(cleanUp, kind, options);
      const [one, two] = [await profile.newPage(), await profile.newPage()];
      await one.goto(`${url}acceptance/plants`);
      await two.goto(`${url}acceptance/plants`);
      const first = await runOn(one, `${group}-tabs-first`, { isTouch });
      const second = await runOn(two, `${group}-tabs-second`, { isTouch });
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
      await second.step("the second tab opens the same comment", async () => {
        await unfolded(second);
        await second.press("1");
      });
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
        await unfolded(second);
        await second.person.sees("Which tab");
      });
      await one.bringToFront();
      await first.step("the reply in the first tab", async () => {
        await unfolded(first);
        await first.person.sees("Which tab");
      });
      await first.step("the session stopped", async () => {
        await ask({ word: "close" });
        await first.person.sees("Disconnected");
      });
      await first.step("and is there again", () => first.person.seesNoLonger("Disconnected"));
      assert.deepEqual([...first.failed(), ...second.failed()], []);
    });
    test(`${group}: the connection is lost and comes back`, { timeout: 600_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const site = await serveWithTool(cleanUp);
      const { isAwayDuring } = site as typeof site & Away;
      const profile = await profileWith(cleanUp, kind, options);
      const page = await profile.newPage();
      await page.goto(`${site.url}acceptance/plants`);
      const run = await runOn(page, `${group}-connection`, { isTouch });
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
      await step("the reply after the server is back", async () => {
        await unfolded(run);
        await person.sees("Did you see this?");
      });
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
    test(`${group}: a hosted page`, { timeout: 500_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const site = await serveHosted(cleanUp);
      const profile = await profileWith(cleanUp, kind, options);
      const page = await profile.newPage();
      await page.goto(`${site.url}/acceptance/plants`);
      const run = await runOn(page, `${group}-hosted`, { isTouch });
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
        const second = await runOn(other, `${group}-hosted-second`, { isTouch });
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
  test(`${kind}: seven tabs of one dev server`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, ask } = await serveWithTool(cleanUp);
    const profile = await profileWith(cleanUp, kind);
    const agent = agentWith(ask as never);
    const tabs: Run[] = [];
    for (let at = 1; at <= 7; at += 1) {
      const page = await profile.newPage();
      await page.goto(`${url}acceptance/plants`);
      tabs.push(await runOn(page, `${kind}-seven-tabs-${at}`, { looks: false }));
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
}

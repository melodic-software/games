import assert from "node:assert/strict";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  backToList,
  type Driven,
  drivenAt,
  expanded,
  looks,
  marked,
} from "./fixtures/acceptance.ts";

const pictures = process.env.ACCEPTANCE_PICTURES ?? "/tmp/acceptance-pictures";

const scrollAll = (part: number): string =>
  `(root) => { for (const one of root.querySelectorAll(".desk *")) if (/auto|scroll/.test(getComputedStyle(one).overflowY)) one.scrollTop = (one.scrollHeight - one.clientHeight) * ${part}; }`;
const scroll = ({ person }: Driven, part: number): Promise<unknown> =>
  person.look({ toString: () => scrollAll(part) } as unknown as (root: ShadowRoot) => unknown);
const air = ({ page }: Driven): Promise<string> => page.locator("#air").innerText();
async function sent(run: Driven): Promise<void> {
  await run.press("Send now");
  await run.person.seesNoLonger("Send now");
  await run.hears();
}

for (const [name, options] of Object.entries(looks)) {
  test(`what a page hands over at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `handover-${name}`, "/acceptance/house", options);
    const { page, person, step, press, note, write, ask } = run;
    await step("start", () => expanded(run));
    await step("a comment keeps the state", async () => {
      await marked(run, "#open");
      await write("It opens too late");
    });
    await step("details with the state", () => press("Details"));
    await step("sent with the state", () => sent(run));
    await step("values", () => press("Page values"));
    await step("groups unfolded", async () => {
      for (const group of ["Ground", "Light", "Air"]) {
        await press(group);
        await page.waitForTimeout(250);
      }
    });
    await step("values in the middle", () => scroll(run, 0.5));
    await step("values at the end", () => scroll(run, 1));
    await step("a value changed by key", async () => {
      await scroll(run, 0);
      await person.look((root) =>
        root.querySelector<HTMLElement>(".row-number [tabindex='0']")?.focus(),
      );
      for (let times = 0; times < 5; times += 1) {
        await page.keyboard.press("ArrowRight");
      }
      await page.waitForTimeout(300);
      note(`After five steps the page says: ${await air(run)}`);
      assert.match(await air(run), /Warmth 26/);
    });
    await step("the page changes a value itself", async () => {
      await page.evaluate("values.warmth.now = 30; show()");
      await page.waitForTimeout(400);
    });
    await step("values suggested", () => press("Suggest these values"));
    await step("words beside the values", () => write("Warmer, please"));
    await step("values are not suggested after all", () => press("Do not suggest these values"));
    await step("sent without the values", async () => {
      await sent(run);
      const { comments } = await ask({ word: "comments" });
      note(`Comments: ${JSON.stringify(comments).slice(0, 900)}`);
    });
    await step("values again", async () => {
      await backToList(run);
      await press("Page values");
    });
    await step("values loaded again", async () => {
      await page.reload();
      await page.waitForTimeout(1200);
      note(`After the reload the page says: ${await air(run)}`);
    });
    await step("closed by Escape after the reload", () => backToList(run));
    await step("lists", async () => {
      await press("Page actions");
      await person.sees("Cold, the lamp is on");
    });
    await step("lists at the end", () => scroll(run, 1));
    await step("an action of the page", async () => {
      await scroll(run, 0);
      await press("Load: Noon");
      await page.waitForTimeout(200);
    });
    await step("the action is done", async () => {
      await page.waitForTimeout(900);
      note(`After Noon the page says: ${await air(run)}`);
      assert.match(await air(run), /Warmth 38/);
    });
    await step("an action that is refused", () => press("Delete: Dawn"));
    await step("an action that fails", () => press("Play: Storm"));
    await step("lists closed", () => backToList(run));
    await step("the conversation", () => press("1"));
    await step("restored", async () => {
      await press("Restore state");
      await person.sees("The page is back in the state of this comment.");
      note(`After restoring the page says: ${await air(run)}`);
      assert.match(await air(run), /Warmth 21/);
    });
    await step("not restored", async () => {
      await page.evaluate("isBroken = true");
      await press("Restore state");
      await person.sees("Not restored");
    });
    await step("conversation closed", () => backToList(run));
    await step("the page hands over nothing any more", async () => {
      await page.evaluate("delete globalThis.screenFeedback");
      await page.waitForTimeout(500);
    });
    assert.deepEqual(run.failed(), []);
  });

  test(`controls at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `switched-${name}`, "/acceptance/plants", options);
    const { page, person, step, press, write, note, ask, has } = run;
    const set = (control: string, value?: string): Promise<unknown> =>
      ask({
        word: "set",
        name: `controls.${control}`,
        scope: "user",
        ...(value && { value }),
      } as never);
    await step("start", () => expanded(run));
    await step("settings", () => press("Settings"));
    await step("controls in the settings", () =>
      person.look((root) => {
        const title = [...root.querySelectorAll<HTMLElement>(".desk *")].find(
          (one) => one.children.length === 0 && one.textContent?.trim() === "Controls",
        );
        title?.scrollIntoView({ block: "start" });
        title?.closest("details")?.setAttribute("open", "");
        return title?.outerHTML.slice(0, 200);
      }),
    );
    await step("controls unfolded", async () => {
      if (await has("Controls")) {
        await press("Controls");
      }
    });
    await step("settings at the end", () => scroll(run, 1));
    await step("settings closed", () => backToList(run));
    await step("four are off", async () => {
      for (const one of ["point", "arrow", "screenshot", "sendAll"]) {
        await set(one, "off");
      }
      await page.waitForTimeout(400);
    });
    await step("a key that is off is pressed", () =>
      press("Point").catch((error: Error) => note(error.message)),
    );
    await step("writing while some are off", async () => {
      await press("Whole page");
      await person.sees("Add");
      await write("Calm and clear");
    });
    await step("the screenshot is off", () =>
      press("Take a screenshot").catch((error: Error) => note(error.message)),
    );
    await step("hidden while writing", async () => {
      for (const one of [
        "wholePage",
        "pen",
        "details",
        "screenshot",
        "search",
        "files",
        "themes",
        "marks",
      ]) {
        await set(one, "hidden");
      }
      await page.waitForTimeout(400);
      note(`The field says: ${await person.words("Comment")}`);
    });
    await step("sent while some are hidden", () => sent(run));
    await step("all are hidden", async () => {
      for (const one of [
        "point",
        "rectangle",
        "ellipse",
        "arrow",
        "sendAll",
        "position",
        "comments",
        "callouts",
      ]) {
        await set(one, "hidden");
      }
      await page.waitForTimeout(500);
    });
    await step("settings while all are hidden", () => press("Settings"));
    await step("everything is back", async () => {
      const all = [
        "point",
        "rectangle",
        "ellipse",
        "arrow",
        "pen",
        "wholePage",
        "marks",
        "screenshot",
        "sendAll",
        "position",
        "search",
        "comments",
        "files",
        "details",
        "callouts",
        "themes",
      ];
      for (const one of all) {
        await set(one);
      }
      await page.waitForTimeout(400);
    });
    await step("closed again", () => backToList(run));
    assert.deepEqual(run.failed(), []);
  });

  test(`a comment is found again at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const group = `found-${name}`;
    const run = await drivenAt(cleanUp, group, "/acceptance/plants", options);
    const { page, person, step, press, write, note, ask, loop } = run;
    const find = async (when: string): Promise<void> => {
      const screenshot = join(loop.folder, `${when}.png`);
      const began = performance.now();
      const found = await ask({ word: "find", comment: "c1", screenshot } as never);
      note(
        `FOUND ${when} after ${Math.round(performance.now() - began)} ms: ${JSON.stringify(found).slice(0, 1800)}`,
      );
      mkdirSync(join(pictures, group), { recursive: true });
      if (found.screenshot) {
        copyFileSync(screenshot, join(pictures, group, `found-${when}.png`));
      }
    };
    await step("start", () => expanded(run));
    await step("a comment", async () => {
      await marked(run, "#bed-3 td:nth-child(2)");
      await write("Wrong bed");
      await sent(run);
    });
    await step("found", () => find("unchanged"));
    await step("found while the person writes", async () => {
      await marked(run, "#title");
      await write("Half a sen");
      await find("while-writing");
      await write("tence");
      note(`The field says: ${await person.words("Comment")}`);
      await press("Add");
    });
    await step("the page scrolled and loaded again", async () => {
      await page.evaluate(() => scrollTo(0, 400));
      await page.reload();
      await page.waitForTimeout(900);
      await find("after-a-reload");
    });
    assert.deepEqual(run.failed(), []);
  });
}

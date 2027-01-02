import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { BrowserContextOptions } from "playwright-core";

import { drivenAt, expanded } from "./fixtures/acceptance.ts";

const examples = join(import.meta.dirname, "..", "schemas", "examples");
const skip = existsSync(join(examples, "feedback-request.choose.example.json"))
  ? false
  : "This version has no requests.";
const example = (name: string) =>
  JSON.parse(readFileSync(join(examples, `feedback-request.${name}.example.json`), "utf8"));

const looks: Readonly<Record<string, BrowserContextOptions>> = {
  "1280-light": {},
  "1280-dark": { colorScheme: "dark" },
  "390-light": { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  "3840-light": { viewport: { width: 3840, height: 2000 } },
  "zoom-200": { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  forced: { forcedColors: "active", colorScheme: "dark" },
};
const receiptIn = (root: ShadowRoot): string =>
  JSON.stringify(
    [...root.querySelectorAll("*")]
      .filter((one) => one.children.length === 0 && one.checkVisibility())
      .map((one) => one.textContent?.trim())
      .filter((words) => /^(Sent|Read|Unread)\b/.test(words ?? "")),
  );
for (const [name, options] of Object.entries(looks)) {
  test(`requests at ${name}`, { timeout: 600_000, skip }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `request-${name}`, "/acceptance/plants", options);
    const { page, person, step, press, has, hit, on, write, note } = run;
    const ask = async (given: object): Promise<void> =>
      void (await run.ask({ word: "request", request: given } as never));
    const heard = async (): Promise<void> =>
      note(`The agent heard: ${JSON.stringify(await run.hears()).slice(0, 1800)}`);
    const approve = example("approve");
    approve.steps[0].target.selector = "#new";
    await step("approve", async () => {
      await ask(approve);
      await person.sees("Is it good to merge?");
    });
    await step("approve sent without a choice", () => press("Send"));
    await step("approve details", () => press("Details"));
    await step("approve before", async () => {
      await press("Details");
      await press("Before");
    });
    await step("request changes without words", async () => {
      await press("Request changes");
      await press("Send");
    });
    await step("request changes with words", () => write("The title is too large"));
    await step("a comment in the request", async () => {
      await press("Point");
      await person.mayMark();
      await hit(await on("#title"));
      await person.sees("Add");
      await write("This one");
      await press("Add");
    });
    await step("approve sent", async () => {
      await press("Send");
      await person.sees("Sent. Thank you.");
      await page.waitForTimeout(1000);
      note(`RECEIPT before the agent reads: ${await person.look(receiptIn)}`);
    });
    await step("read by the agent", async () => {
      await heard();
      await page.waitForTimeout(1000);
      note(`RECEIPT after the agent has read: ${await person.look(receiptIn)}`);
    });
    await step("withdrawn", () => press("Withdraw my answers"));
    await step("choose", async () => {
      await ask(example("choose"));
      await person.sees("Which layout");
    });
    await step("nothing chosen", () => press("Next"));
    await step("board chosen", () => press("Board"));
    await step("loaded again in the middle", async () => {
      await page.reload();
      await page.waitForTimeout(1200);
    });
    await step("the value", async () => {
      if (!(await has("Keep"))) {
        await press("Next");
      }
    });
    await step("value changed by key", async () => {
      await person.look((root) =>
        root.querySelector<HTMLElement>(".slide [role='slider']")?.focus(),
      );
      await page.keyboard.press("ArrowRight");
    });
    await step("check before sending", () => press("Next"));
    await step("choose sent", async () => {
      await press("Send 2 answers");
      const begun = Date.now();
      let all: unknown[] = [];
      const isThere = (): boolean => /"cards-1".*"board"/.test(JSON.stringify(all));
      while (!isThere() && Date.now() - begun < 60_000) {
        all = [...all, ...(await run.hears())];
      }
      note(
        `The answers ${isThere() ? "arrived" : "DID NOT ARRIVE"} after ${Date.now() - begun} ms.`,
      );
      note(`The agent heard: ${JSON.stringify(all).slice(0, 4000)}`);
    });
    await step("guide", async () => {
      await ask(example("guide"));
      await person.sees("Did it work?");
    });
    await step("guide could not", async () => {
      await press("Could not");
      await write("The link was dead");
    });
    await step("guide next", () => press("Next"));
    await step("guide skipped", async () => {
      if (!(await has("Skip"))) {
        await press("Details");
      }
      await press("Skip");
    });
    await step("guide at the end", async () => {
      if (await has("Skip")) {
        await press("Skip");
      }
    });
    await step("the list beside a request", async () => {
      await expanded(run);
    });
    await step("the agent replaces the request while it is answered", () =>
      ask({ ...approve, id: "start-screen-9", title: "Another look at the start" }),
    );
    assert.deepEqual(run.failed(), []);
  });
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { agentWith, expanded, marked, offerSaves, type Run, runOn } from "./fixtures/acceptance.ts";
import { type Kind, kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

interface Place {
  readonly selector: string;
  readonly at: number;
}
const middleOf = (root: ShadowRoot, { selector, at }: Place): { x: number; y: number } | null => {
  const one = [...root.querySelectorAll(selector)].filter((each) => each.checkVisibility()).at(at);
  one?.scrollIntoView({ block: "nearest" });
  const box = one?.getBoundingClientRect();
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
};
const numberOf = (root: ShadowRoot, selector: string): number =>
  [...root.querySelectorAll(selector)].filter((one) => one.checkVisibility()).length;

async function openAt(cleanUp: AsyncDisposableStack, kind: Kind, path: string, group: string) {
  const site = await serveWithTool(cleanUp);
  const profile = await newProfile(kind, cleanUp);
  if (kind !== "chromium") {
    await noteRoots(profile);
  }
  const page = await profile.newPage();
  await page.goto(`${site.url}${path}`);
  const run = await runOn(page, `second-press/${kind}-${group}`, { looks: false });
  await page.waitForTimeout(1200);
  await expanded(run);
  return { site, run, page };
}
async function clickWithHold(page: Page, hold: number): Promise<void> {
  await page.mouse.down();
  await page.waitForTimeout(hold);
  await page.mouse.up();
}
async function doubleOn(run: Run, what: string, place: Place): Promise<void> {
  const { page, person, note } = run;
  const at = (await person.look(middleOf, place)) ?? assert.fail(`${what}: there is no key.`);
  const before = await person.look(numberOf, place.selector);
  await page.mouse.move(at.x, at.y);
  await clickWithHold(page, 50);
  await page.waitForTimeout(70);
  await clickWithHold(page, 50);
  await page.waitForTimeout(900);
  const after = await person.look(numberOf, place.selector);
  note(
    `DOUBLE ${what}: ${before} > ${after}${before - after > 1 ? " WRONG, MORE THAN ONE IS GONE" : ""}`,
  );
}

const examples = join(import.meta.dirname, "..", "schemas", "examples");
const namesIn = (root: ShadowRoot): readonly string[] =>
  [...root.querySelectorAll("button")]
    .filter((one) => one.checkVisibility())
    .map((one) => one.ariaLabel ?? one.textContent);
const wordsOfList = (root: ShadowRoot): string =>
  root.querySelector(".page-lists")?.textContent ?? "";
async function drawAgain(page: Page, alike: boolean, every: number): Promise<void> {
  await page.evaluate(
    (given) => {
      clearInterval(Reflect.get(globalThis, "again") as number);
      const now = { round: 0, hear: (): void => undefined };
      const acted: string[] = [];
      const entryAt = (at: number): object => ({
        id: `m${at}`,
        title: given.alike ? "Moment" : `Moment ${at}`,
        description: `Round ${now.round}`,
        actions: [{ id: "load", title: "Load" }],
      });
      const lists = {
        read: () => [{ id: "moments", title: "Moments", entries: [1, 2, 3].map(entryAt) }],
        act: async (_list: string, entry: string) => void acted.push(entry),
      };
      const subscribe = (changed: () => void): (() => void) => {
        now.hear = changed;
        return () => undefined;
      };
      Object.assign(globalThis, { acted, screenFeedback: { lists, subscribe } });
      const next = (): void => {
        now.round += 1;
        now.hear();
      };
      Object.assign(globalThis, { again: given.every > 0 ? setInterval(next, given.every) : 0 });
    },
    { alike, every },
  );
  await page.waitForTimeout(1200);
}
async function pressTwenty({ page, person }: Run): Promise<string> {
  const counted = { arrived: 0, wrong: 0 };
  const drawnFirst = await person.look(wordsOfList);
  for (let times = 0; times < 20; times += 1) {
    const at =
      (await person.look(middleOf, { selector: ".page-lists button", at: 1 })) ??
      assert.fail("There is no key.");
    await page.evaluate("acted.length = 0");
    await page.mouse.move(at.x, at.y);
    await clickWithHold(page, 90);
    await page.waitForTimeout(650 + times * 13);
    const acted = ((await page.evaluate("acted")) as readonly string[]).join();
    counted.arrived += Number(acted === "m2");
    counted.wrong += Number(!["", "m2"].includes(acted));
  }
  const isDrawnAgain = drawnFirst !== (await person.look(wordsOfList));
  return `${isDrawnAgain ? "was drawn again" : "stayed"}: ${counted.arrived} of 20 arrived, ${counted.wrong} wrong`;
}

for (const kind of kinds) {
  test(`${kind}: double clicks where keys have the same name`, { timeout: 500_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { site, run, page } = await openAt(cleanUp, kind, "acceptance/plants", "names");
    const { person, step, press, write, note } = run;
    const agent = agentWith(site.ask as never);
    for (const at of [0, 1, -1]) {
      await step(`saved games with one name, key ${at}`, async () => {
        await offerSaves(run, ["Autumn", "Autumn", "Autumn", "Autumn"]);
        await doubleOn(run, `entry ${at}`, { selector: ".page-lists button", at });
        note(`  deleted: ${await page.evaluate("acted.join()")}`);
      });
    }
    await step("files with one name", async () => {
      await page.keyboard.press("Escape");
      await marked(run, "#new");
      await write("Three files");
      await person.look((root) => {
        const dataTransfer = new DataTransfer();
        for (const words of ["one", "two", "three"]) {
          dataTransfer.items.add(new File([words], "plan.txt", { type: "text/plain" }));
        }
        root.activeElement?.dispatchEvent(
          new DragEvent("drop", { bubbles: true, composed: true, cancelable: true, dataTransfer }),
        );
      });
      await page.waitForTimeout(1500);
      await doubleOn(run, "file", { selector: ".editor .writing-drop", at: 0 });
      await press("Send now");
      await person.seesNoLonger("Send now");
    });
    await step("two messages with the same words", async () => {
      await agent.hears();
      await agent.replies(["c1", "question", "Which ones?"]);
      await person.sees("Which ones?");
      await press("1");
      for (let times = 0; times < 2; times += 1) {
        await write("All of them");
        await press("Send now");
        await page.waitForTimeout(900);
        if (!(await run.has("Reply"))) {
          await press("1");
        }
      }
    });
    await step("withdraw twice", () =>
      doubleOn(run, "withdraw", {
        selector: "button[aria-label='Withdraw \"All of them\"']",
        at: 0,
      }),
    );
    await step("edit twice", async () => {
      await doubleOn(run, "edit", { selector: "button[aria-label='Edit \"All of them\"']", at: 0 });
      note(
        `  the field after Edit: ${await person
          .words("Comment")
          .catch(() => person.words("Reply"))
          .catch((error: Error) => error.message.slice(0, 200))}`,
      );
    });
    assert.deepEqual(run.failed(), []);
  });

  test(`${kind}: double clicks in a request`, { timeout: 500_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { site, run, page } = await openAt(cleanUp, kind, "acceptance/plants", "request");
    const { person, step, press, note } = run;
    const ask = async (name: string): Promise<void> => {
      const path = join(examples, `feedback-request.${name}.example.json`);
      const request = JSON.parse(readFileSync(path, "utf8"));
      await site.ask({ word: "request", request } as never);
    };
    const twice = async (what: string, name: string): Promise<void> => {
      const before = await person.look(namesIn);
      const at = before.findIndex((one) => one.startsWith(name));
      note(`BEFORE ${what}: ${before.join(" | ")}`);
      assert.ok(at >= 0, `There is no "${name}".`);
      const place = await person.look(middleOf, { selector: "button", at });
      assert.ok(place);
      await page.mouse.move(place.x, place.y);
      await clickWithHold(page, 50);
      await page.waitForTimeout(70);
      await clickWithHold(page, 50);
      await page.waitForTimeout(900);
      note(`AFTER ${what}: ${(await person.look(namesIn)).join(" | ")}`);
    };
    await step("two questions answered", async () => {
      await ask("choose");
      await person.sees("Which layout");
      await press("Board");
      await press("Next");
      await press("Keep");
      await press("Next");
    });
    await step("change twice at the check", () => twice("Change at the check", "Change: "));
    await step("sent", async () => {
      await press("Next");
      if (await run.has("Next")) {
        await press("Next");
      }
      await press("Send 2 answers");
      await person.sees("Sent. Thank you.");
      await expanded(run);
    });
    await step("the conversation of the request", async () => {
      const before = await person.look(namesIn);
      note(`LIST ${before.join(" | ")}`);
      await press(before.find((one) => one.startsWith("Open ")) ?? "1");
    });
    await step("change twice in the conversation", () => twice("Change in it", "Change"));
    assert.deepEqual(run.failed(), []);
  });

  test(`${kind}: a press while the list is drawn again`, { timeout: 500_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { run, page } = await openAt(cleanUp, kind, "acceptance/plants", "redrawn");
    const cases = [false, true].flatMap((isAlike) =>
      [0, 1000, 250, 100].map((every) => ({ isAlike, every })),
    );
    for (const { isAlike, every } of cases) {
      const what = `${isAlike ? "same names" : "own names"}, drawn again every ${every || "never"} ms`;
      await run.step(what, async () => {
        await drawAgain(page, isAlike, every);
        if ((await run.person.look(numberOf, ".page-lists button")) === 0) {
          await run.press("Page actions");
          await page.waitForTimeout(600);
        }
        run.note(`PRESSED ${what}, ${await pressTwenty(run)}`);
      });
    }
    assert.deepEqual(run.failed(), []);
  });
}

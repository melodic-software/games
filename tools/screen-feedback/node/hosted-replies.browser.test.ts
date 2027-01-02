import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { suite, test } from "node:test";

import type { BrowserContext, Page } from "playwright-core";

import type { Adapter } from "../browser/adapter.ts";
import { type Game, startGame } from "./fixtures/canvas-game.ts";
import { goodTag, serveHosted, tagWithReplies, toolStands } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { say } from "./fixtures/work-on-page.ts";

interface World {
  game: Game;
  screenFeedback: Adapter;
}
const ballNow = (page: Page): Promise<number> =>
  page.evaluate(() => (globalThis as unknown as World).game.ballX);

async function visit(profile: BrowserContext, url: string) {
  const page = await profile.newPage();
  await page.goto(`${url}/page`);
  const person = await personAt(page);
  return {
    page,
    person,
    async open(): Promise<void> {
      await person.pressSlowly("Feedback");
      await toolStands(page);
      await person.pressSlowly("Expand");
    },
  };
}
async function sends(person: Person, words: string): Promise<void> {
  await say(person, words);
  await person.press("Add");
  await person.press("Send all");
  await person.sees("Sent. Thank you.");
}
const openComment = (person: Person): Promise<unknown> =>
  person.look((root) => root.querySelector<HTMLElement>("button.thread")?.click());
const rowsThatSay = (person: Person, words: string): Promise<number> =>
  person.look(
    (root, wanted) =>
      [...root.querySelectorAll(".thread")].filter((one) => one.textContent.includes(wanted))
        .length,
    words,
  );

async function twoPeople(kind: Kind, cleanUp: AsyncDisposableStack) {
  const site = await serveHosted(cleanUp, tagWithReplies);
  const [one, other] = [await newProfile(kind, cleanUp), await newProfile(kind, cleanUp)];
  const first = await visit(one, site.url);
  await first.open();
  await sends(first.person, "Too slow");
  const second = await visit(other, site.url);
  await second.open();
  await sends(second.person, "Too dark");
  const [tooSlow = assert.fail("Nothing came."), tooDark = assert.fail("Only one came.")] =
    site.service.entries;
  assert.equal(await valueAtLast(async () => site.replies.readers(), 2), 2);
  return { ...site, one, first, second, tooSlow, tooDark };
}

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`replies on a hosted page in ${kind}`, () => {
    test("a comment brings the state that leads back to its moment", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url, service } = await serveHosted(cleanUp, goodTag);
      const { page, person, open } = await visit(await newProfile(kind, cleanUp), url);
      await startGame(page);
      await open();
      await sends(person, "Too slow");
      const [{ pageState, message } = assert.fail("Nothing came.")] = service.entries;
      assert.deepEqual(pageState, { ballX: 400, speed: 3 });
      assert.match(message, /\nState: Ball at 400, speed 3\n/);
      await page.evaluate(() =>
        (globalThis as unknown as World).screenFeedback.lists?.act("levels", "first", "start"),
      );
      assert.equal(await ballNow(page), 200);
      await page.evaluate(
        (now) => (globalThis as unknown as World).screenFeedback.state?.restore(now as never),
        pageState,
      );
      assert.equal(await ballNow(page), 400);
    });

    test("the person sees a reply once, also after the page was closed", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url, replies, one, first, tooSlow } = await twoPeople(kind, cleanUp);
      replies.say({
        id: randomUUID(),
        inReplyTo: tooSlow.id,
        status: "question",
        text: "Which speed?",
      });
      await first.person.sees("Which speed?");
      await first.page.close();
      const later = {
        id: randomUUID(),
        inReplyTo: tooSlow.id,
        status: "question",
        text: "Or a level?",
      };
      replies.say({ ...later, status: "question" });
      const { page, person } = await visit(one, url);
      await toolStands(page);
      await person.sees("Or a level?");
      assert.equal(await rowsThatSay(person, "Or a level?"), 1);
      replies.say({ ...later, status: "question" });
      replies.say({
        id: randomUUID(),
        inReplyTo: tooSlow.id,
        status: "in-progress",
        text: "On it",
      });
      await person.sees("In progress");
      await openComment(person);
      const times = (): Promise<number> =>
        person.look(
          (root) => root.querySelector(".editor")?.textContent.split("Or a level?").length ?? 0,
        );
      assert.equal(await valueAtLast(times, 2), 2);
    });

    test("a second person does not find the words of the first", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { replies, first, second, tooSlow, tooDark } = await twoPeople(kind, cleanUp);
      const heard: string[] = [];
      second.page.on("console", (line) => heard.push(line.text()));
      const toFirst = { inReplyTo: tooSlow.id, status: "question" } as const;
      replies.say({ ...toFirst, id: randomUUID(), text: "Which speed?" });
      replies.say({ ...toFirst, id: randomUUID(), text: "Sent to all" }, true);
      replies.say({
        id: randomUUID(),
        inReplyTo: tooDark.id,
        status: "question",
        text: "Which lamp?",
      });
      await first.person.sees("Sent to all");
      await second.person.sees("Which lamp?");
      const databases = (page: Page): Promise<string> =>
        page.evaluate(async () => {
          const found: unknown[] = [];
          for (const { name = "" } of await indexedDB.databases()) {
            const database = await new Promise<IDBDatabase>((resolve) => {
              const opening = indexedDB.open(name);
              opening.onsuccess = () => resolve(opening.result);
            });
            for (const store of database.objectStoreNames) {
              const all = database.transaction(store).objectStore(store).getAll();
              await new Promise((resolve) => {
                all.onsuccess = resolve;
              });
              found.push(all.result);
            }
            database.close();
          }
          return JSON.stringify(found);
        });
      assert.match(await databases(first.page), /Which speed\?.*Sent to all/);
      const kept = await databases(second.page);
      assert.match(kept, /Which lamp\?/);
      assert.doesNotMatch(kept, /Too slow|Which speed\?|Sent to all/);
      const shown = await second.person.look((root) => root.textContent);
      assert.doesNotMatch(shown, /Too slow|Which speed\?|Sent to all/);
      assert.deepEqual(heard, []);
    });

    test("nobody is said to have read what a service took", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveHosted(cleanUp, goodTag);
      const { person, open } = await visit(await newProfile(kind, cleanUp), url);
      await open();
      await sends(person, "Too slow");
      await openComment(person);
      const status = (): Promise<string> =>
        person.look((root) => root.querySelector(".editor .status")?.textContent ?? "");
      assert.equal(await valueAtLast(status, "Sent"), "Sent");
    });
  });
}

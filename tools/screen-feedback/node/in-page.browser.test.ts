import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { suite, test } from "node:test";

import { browserNamed } from "@melodic-software/browser-launcher";

import type { DeliveredReply } from "../core/annotation.ts";
import { changedRequest } from "../core/fixtures/changed-request.ts";
import type { FeedbackRequest } from "../core/generated/feedback-request.ts";
import { bundle } from "./bundle.ts";
import type { Report } from "./fixtures/page-that-sends.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

async function pageThatSends(cleanUp: AsyncDisposableStack) {
  const [script, site, browser] = await Promise.all([
    bundle("../node/fixtures/page-that-sends.ts", { isModule: true }),
    servePages(cleanUp),
    (await browserNamed("local-chromium")).open(cleanUp),
  ]);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const came: Report[] = [];
  await page.exposeFunction("sendReport", (report: Report) => void came.push(report));
  async function open(how: {
    readonly isOffline: boolean;
    readonly bringsReplies?: boolean;
    readonly asked?: FeedbackRequest;
  }) {
    await page.goto(`${site}/next`);
    await page.evaluate((given) => Object.assign(globalThis, given), how);
    await page.addScriptTag({ content: script, type: "module" });
    await page.waitForSelector("[data-screen-feedback]", { state: "attached" });
    return personAt(page);
  }
  const say = (reply: DeliveredReply): Promise<unknown> =>
    page.evaluate((detail) => dispatchEvent(new CustomEvent("reply", { detail })), reply);
  return { came, open, say };
}

suite("a page that sends with its own function", () => {
  test("it takes the comments, also those that waited", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { came, open } = await pageThatSends(cleanUp);
    const before = await open({ isOffline: true });
    await before.press("Expand");
    await before.press("Whole page");
    await before.write("Wider");
    await before.press("Take a screenshot");
    await before.press("Visible page");
    await before.seesNoLonger("Saving file");
    await before.press("Send all");
    await before.sees("Not delivered");
    assert.equal(came.length, 0);

    const after = await open({ isOffline: false });
    await after.sees("Sent");
    await after.press("Settings");
    await after.sees("the makers of the sample");
    const [report, ...others] = came;
    assert.equal(others.length, 0);
    assert.equal(report?.text, "Wider");
    assert.equal(report.pictures.length, 1);
    assert.ok((report.pictures[0] ?? 0) > 1000);
  });

  test("it brings a reply to the comment, and none without onReply", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { came, open, say } = await pageThatSends(cleanUp);
    const person = await open({ isOffline: false, bringsReplies: true });
    await person.press("Expand");
    await person.press("Whole page");
    await person.write("Wider");
    await person.press("Add");
    await person.press("Send all");
    await person.sees("Sent. Thank you.");
    const [{ id: inReplyTo } = assert.fail("Nothing came.")] = came;
    const words = "By how much?";
    await say({ id: randomUUID(), inReplyTo, status: "question", text: words });
    await person.sees(words);
    const filters = (at: typeof person): Promise<number> =>
      at.look((root) => root.querySelectorAll(".thread-list > .filters").length);
    assert.equal(await filters(person), 1);

    const without = await open({ isOffline: false });
    await without.sees("Your comments go to the people who make this page.");
    assert.equal(await filters(without), 0);
  });

  test("it learns which of its requests an answer belongs to", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { came, open } = await pageThatSends(cleanUp);
    const {
      steps: [first],
    } = changedRequest("guide", {});
    const asked = changedRequest("guide", { id: "my-visit", steps: [first] });
    const person = await open({ isOffline: false, asked });
    await person.sees("Join a table");
    await person.press("Done");
    await person.press("Send");
    await person.sees("Sent. Thank you.");
    assert.equal(await valueAtLast(async () => came.length, 1), 1);
    const [{ request, answers } = assert.fail("Nothing came.")] = came;
    assert.deepEqual([request, answers], ["my-visit", [{ question: "join", answer: "done" }]]);
  });
});

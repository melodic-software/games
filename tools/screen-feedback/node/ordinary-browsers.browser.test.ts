import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { goodTag, serveHosted } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { heardBy } from "./fixtures/places.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const toolStands = (page: Page): Promise<unknown> =>
  page.waitForSelector('[data-screen-feedback="tool"]', { state: "attached" });

async function openHosted(kind: Kind, cleanUp: AsyncDisposableStack) {
  const site = await serveHosted(cleanUp);
  const profile = await newProfile(kind, cleanUp);
  async function load(path: string): Promise<{ page: Page; person: Person }> {
    const page = await profile.newPage();
    await page.goto(site.address + path);
    return { page, person: await personAt(page) };
  }
  async function open(path: string): Promise<{ page: Page; person: Person }> {
    const { page, person } = await load(path);
    await person.press("Feedback");
    await toolStands(page);
    return { page, person };
  }
  return { ...site, profile, load, open };
}
function refuseStorage(): void {
  const refuse = (): never => {
    throw new DOMException("Refused", "SecurityError");
  };
  for (const name of ["indexedDB", "localStorage"]) {
    Object.defineProperty(globalThis, name, { get: refuse });
  }
  LockManager.prototype.request = async () => refuse();
}
function forgetWhatIsNew(): void {
  for (const [holder, ...names] of [
    [globalThis, "navigation"],
    [Map.prototype, "getOrInsert", "getOrInsertComputed"],
    [Uint8Array, "fromBase64", "fromHex"],
    [Element.prototype, "moveBefore", "currentCSSZoom"],
    [RegExp, "escape"],
    [Promise, "try"],
  ] as const) {
    for (const name of names) {
      if (!Reflect.deleteProperty(holder, name)) {
        throw new Error(`${name} stays`);
      }
    }
  }
}
async function pointAt(page: Page, person: Person, selector: string): Promise<void> {
  await person.press("Point");
  const box = await page.locator(selector).boundingBox();
  await person.mark((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
}

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`on a hosted page in ${kind}`, () => {
    test("a comment arrives once, also when the answer is lost", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await person.sees("Comments go to example/app #12");
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await person.sees("↵");
      // Why: a browser can send such a request again by itself.
      service.faults.push("lost-answer", "lost-answer");
      await page.keyboard.press("Control+Enter");
      await person.sees("Not arrived yet");
      await person.sees("Waiting to go out");
      service.faults.length = 0;
      await person.press("Try again");
      await person.seesNoLonger("Waiting to go out");
      await person.sees("Sent");
      const [first, ...others] = service.entries;
      assert.equal(others.length, 0);
      const { repository, targetNumber, pagePath, viewport } = first ?? {};
      assert.deepEqual([repository, targetNumber, pagePath], ["example/app", 12, "/page"]);
      assert.equal(viewport, "1280x800");
      assert.match(
        first?.message ?? "",
        /^Too small\n\nComment [0-9a-f]{12}\nAbout: #save, "\[Save\]"\nVersion: 3f2a91c$/,
      );
    });

    test("in a narrow window the notice hides no key, and there is a way out", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await page.setViewportSize({ width: 360, height: 740 });
      await page.reload();
      await person.press("Feedback");
      await toolStands(page);
      await pointAt(page, person, "#save");
      await person.write("Too small");
      service.faults.push("lost-answer", "lost-answer");
      await page.keyboard.press("Control+Enter");
      await person.sees("Not arrived yet");
      const covered = await person.look((root) => {
        const says = root.querySelector(".presence-says")?.getBoundingClientRect() ?? new DOMRect();
        const keys = [...root.querySelectorAll(".desk header button")];
        return keys
          .filter((key) => key.checkVisibility())
          .filter((key) => {
            const { left, right, top, bottom } = key.getBoundingClientRect();
            return left < says.right && right > says.left && top < says.bottom && bottom > says.top;
          })
          .map((key) => key.textContent);
      });
      assert.deepEqual(covered, []);
      service.faults.length = 0;
      await person.press("Try again");
      await person.seesNoLonger("Not arrived yet");
      assert.equal(service.entries.length, 1);
    });

    test("what is not sent outlives the page, and all windows know it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load, open, service } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await page.keyboard.press("Enter");
      await person.sees("Not sent");
      const { page: other, person: there } = await load("/page");
      await toolStands(other);
      await there.sees("Too small");
      await page.close();
      await other.reload();
      await toolStands(other);
      await there.sees("Too small");
      service.faults.push("sign-in");
      await there.press("Send all");
      await there.sees("You are not signed in");
      const { page: third } = await load("/page");
      await toolStands(third);
      await there.sees("Sent");
      await there.seesNoLonger("You are not signed in");
      assert.equal(service.entries.length, 1);
    });

    test("a page loads a small launcher, and the tool when somebody wants it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load, loaded } = await openHosted(kind, cleanUp);
      const { page, person } = await load("/page");
      await person.sees("Feedback");
      await page.waitForLoadState("networkidle");
      assert.deepEqual(loaded, ["/screen-feedback.js"]);
      const before = (await heardBy(page)).length;
      await page.keyboard.press("Alt+Shift+F");
      await toolStands(page);
      const box = await page.locator("#save").boundingBox();
      await person.mark((box?.x ?? 0) + 5, (box?.y ?? 0) + 5);
      await person.write("Too small");
      await person.sees("↵");
      const heard = (await heardBy(page)).slice(before);
      // Why: until a letter follows, these can be for the page.
      assert.deepEqual(
        heard.filter((one) => !/ (Alt|Shift)$/.test(one)),
        [],
      );
      assert.equal(loaded.length, 2);
    });

    test("a tool that did not load can be asked for again", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load, profile } = await openHosted(kind, cleanUp);
      const { page, person } = await load("/page");
      await profile.route(/feedback-/, (route) => route.abort());
      await person.press("Feedback");
      await person.sees("The tool did not load");
      await profile.unroute(/feedback-/);
      await person.press("Try again");
      await toolStands(page);
      assert.equal(await page.locator("[data-screen-feedback]").count(), 1);
    });

    test(
      "without storage a comment goes out at once, and nothing is lost without a word",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { open, service, profile } = await openHosted(kind, cleanUp);
        await profile.addInitScript(refuseStorage);
        const { page, person } = await open("/page");
        const questions: string[] = [];
        page.on("dialog", async (dialog) => {
          questions.push(dialog.type());
          await dialog.accept();
        });
        await person.sees("This browser keeps nothing");
        await pointAt(page, person, "#save");
        await person.write("Too small");
        await page.keyboard.press("Control+Enter");
        await person.sees("Sent");
        assert.equal(service.entries.length, 1);
        await page.reload();
        assert.deepEqual(questions, []);

        await person.press("Feedback");
        await toolStands(page);
        await pointAt(page, person, "#save");
        await person.write("Too pale");
        await person.sees("↵");
        service.faults.push("sign-in");
        await page.keyboard.press("Control+Enter");
        await person.sees("It is lost when you close this page");
        const closed = page.waitForEvent("close");
        await page.close({ runBeforeUnload: true });
        await closed;
        assert.deepEqual(questions, ["beforeunload"]);
      },
    );

    test(
      "all that waits arrives when the tab is closed, and the next visit does not count it again",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { load, open, service, pace, taken } = await openHosted(kind, cleanUp);
        const { page, person } = await open("/page");
        const all = ["One", "Two", "Three", "Four"];
        for (const words of all) {
          await person.press("Say what you want");
          await person.write(words);
          await page.keyboard.press("Enter");
          await person.sees(words);
        }
        pace.milliseconds = 500;
        await person.press("Send all");
        await person.sees("Waiting to go out");
        await page.close();
        assert.equal(await valueAtLast(async () => taken.length, all.length), all.length);
        const { page: next } = await load("/page");
        await toolStands(next);
        assert.equal(await valueAtLast(async () => service.entries.length, all.length), all.length);
        assert.equal(taken.length, all.length);
      },
    );

    test("the page hears nothing, and words that are dictated may come late", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      const before = (await heardBy(page)).length;
      await pointAt(page, person, "#save");
      await page.keyboard.press("Enter");
      await page.keyboard.insertText("This is too small");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      await person.seesNoLonger("Add");
      await page.keyboard.insertText("and too pale");
      assert.equal(await person.words("Comment"), "This is too small and too pale");
      await page.keyboard.press("Control+Enter");
      await person.seesNoLonger("Add");
      await page.keyboard.insertText("Make it green");
      assert.equal(await person.words("Reply"), "Make it green");
      assert.deepEqual((await heardBy(page)).slice(before), []);
      assert.equal(
        await page.evaluate(() => document.querySelector("[data-screen-feedback]")?.shadowRoot),
        null,
      );
    });

    test("words stay in the tool when the page opens a dialog", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/dialog");
      await person.press("Say what you want");
      await person.write("One");
      await page.evaluate(() => document.querySelector("dialog")?.showModal());
      await page.waitForFunction(() => document.querySelector("dialog > [data-screen-feedback]"));
      await person.write(" two");
      assert.equal(await person.words("About the whole page"), "One two");
    });

    test("a frame is marked from outside", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/prototype");
      await person.press("Point");
      await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
      const box = await page.locator("#design").boundingBox();
      await page.mouse.click((box?.x ?? 0) + 50, (box?.y ?? 0) + 50);
      await person.write("The button in here");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      assert.match(service.entries[0]?.message ?? "", /\nAbout: a point in #design\n/);
    });

    test("in a frame with the same tag there is no second tool", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openHosted(kind, cleanUp);
      const { page } = await open("/touched");
      const inside = page.frameLocator("iframe");
      await inside.locator("#note").click();
      await page.keyboard.press("Alt+Shift+F");
      await inside.locator("#save").click();
      const frame = page.frames().at(-1);
      assert.equal(await frame?.locator("[data-screen-feedback]").count(), 0);
      assert.ok(await frame?.evaluate(() => Reflect.get(globalThis, "heard").includes("saved")));
    });

    test("a mistake in the tag is an error on the page, and no tool", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const wrong = goodTag.replace("data-target", "data-issue");
      const { address } = await serveHosted(cleanUp, wrong);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const error = page.waitForEvent("pageerror");
      await page.goto(`${address}/page`);
      assert.match((await error).message, /no setting "issue"/);
      assert.equal(await page.locator("[data-screen-feedback]").count(), 0);
    });
  });

  suite(`on a page of a dev server in ${kind}`, () => {
    test("person and agent hear each other, also after the session was stopped", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { address, ask } = await serveWithTool(cleanUp);
      await page.goto(`${address}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await ask({ word: "close" });
      await person.sees("Not connected");
      await person.seesNoLonger("Not connected");
      await page.keyboard.press("Control+Enter");
      const { batches } = await ask({ word: "listen" });
      const [{ id: batch }] = batches as [{ id: string }];
      await ask({ word: "ack", batch });
      await ask({ word: "answer", answers: [{ comment: "c1", status: "done", words: "Bigger" }] });
      await person.sees("Bigger");
      const comments = (await ask({ word: "comments" })).comments as readonly unknown[];
      assert.equal(comments.length, 1);
    });

    test("what the server refuses holds up nothing that follows", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { address, ask } = await serveWithTool(cleanUp);
      await page.goto(`${address}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      const isTooMuch = /Far too many words/;
      await page.route(/session/, (route, request) =>
        isTooMuch.test(request.postData() ?? "")
          ? route.fulfill({ status: 413 })
          : route.continue(),
      );
      await page.keyboard.insertText("Far too many words");
      await person.sees("Not kept");
      await page.keyboard.press("Control+A");
      await person.write("Too small");
      await person.seesNoLonger("Not kept");
      await page.keyboard.press("Control+Enter");
      const { batches } = await ask({ word: "listen" });
      assert.equal((batches as readonly unknown[]).length, 1);
    });
  });
}

test("a browser from before the newest features has the whole tool", {
  skip: whyNot("chromium"),
  timeout: 60_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, service, profile } = await openHosted("chromium", cleanUp);
  await profile.addInitScript(forgetWhatIsNew);
  const { page, person } = await open("/page");
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  await pointAt(page, person, "#save");
  await person.write("Too small");
  await page.keyboard.press("Enter");
  await person.sees("Not sent");
  await page.reload();
  await toolStands(page);
  await person.press("Send all");
  await person.sees("Sent");
  assert.deepEqual([service.entries.length, errors], [1, []]);
});

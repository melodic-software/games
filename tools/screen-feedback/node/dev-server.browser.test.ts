import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { Page, WebSocketRoute } from "playwright-core";

import { hasBody } from "../core/annotation.ts";
import { textOf } from "../core/text.ts";
import type { Asked, FromDocument, ToDocument } from "../core/wire.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import {
  asksBeforeItCloses,
  cursorOn,
  dropPlan,
  pointAt,
  pointOn,
} from "./fixtures/work-on-page.ts";

type Pass = (asked: Asked, pass: () => void, page: WebSocketRoute) => void;
const watchMessages = (page: Page, act: Pass): Promise<void> =>
  page.routeWebSocket(/session/, (ofPage) => {
    const ofSession = ofPage.connectToServer();
    ofPage.onMessage((text) => act(JSON.parse(String(text)), () => ofSession.send(text), ofPage));
  });
const timeForTwoTries = 2500;
const morePagesThanConnections = 8;

const longestSavingMilliseconds = 40_000;

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`on a page of a dev server in ${kind}`, () => {
    test("person and agent hear each other, also after the session was stopped", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await ask({ word: "close" });
      await person.sees("Disconnected");
      await person.seesNoLonger("Disconnected");
      await page.keyboard.press("Control+Enter");
      const { batches } = await ask({ word: "listen" });
      const [{ id: batch }] = batches as [{ id: string }];
      await ask({ word: "ack", batch });
      await ask({ word: "reply", replies: [{ comment: "c1", status: "done", text: "Bigger" }] });
      await person.press("Resolved");
      await person.sees("Bigger");
      const comments = (await ask({ word: "comments" })).comments as readonly unknown[];
      assert.equal(comments.length, 1);
    });

    test("a file of 60 MB arrives whole", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.look((root) => {
        const piece = Uint8Array.from({ length: 1_000_003 }, (_, at) => at % 251);
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(Array<BlobPart>(60).fill(piece), "film.bin"));
        const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
        root.activeElement?.dispatchEvent(new DragEvent("drop", options));
      });
      await person.sees("film.bin");
      await person.sees("Saving file");
      await person.seesNoLonger("Saving file", longestSavingMilliseconds);
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      const { comment } = (await ask({ word: "comments", comment: "c1" })) as {
        comment: { files: readonly { path: string }[] };
      };
      const content = readFileSync(comment.files[0]?.path ?? "");
      assert.equal(content.length, 60 * 1_000_003);
      const isWrong = content.findIndex((byte, at) => byte !== (at % 1_000_003) % 251);
      assert.equal(isWrong, -1);
    });

    test("a program that was killed is noticed within five seconds", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, signal } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Offline");
      const begun = Date.now();
      signal("SIGKILL");
      await person.sees("Disconnected");
      assert.ok(Date.now() - begun < 5000, `It took ${Date.now() - begun} ms.`);
      await person.sees("Offline");
    });

    test("what is sent to a program that hangs stays here, and arrives once", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask, signal } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too");
      await person.seesKey("Send all");
      signal("SIGSTOP");
      cleanUp.defer(() => signal("SIGCONT"));
      await person.write(" small");
      await page.keyboard.press("Control+Enter");
      await person.sees("Disconnected");
      assert.equal(await person.words("Comment"), "Too small");
      assert.equal(await asksBeforeItCloses(page), true);
      signal("SIGCONT");
      await person.seesNoLonger("Disconnected");
      const { batches } = await ask({ word: "listen" });
      const [{ comments }, ...others] = batches as [{ comments: { text: string }[] }];
      assert.deepEqual([comments.map(({ text }) => text), others], [["Too small"], []]);
      const all = (await ask({ word: "comments" })).comments as readonly unknown[];
      assert.equal(all.length, 1);
    });

    test("words from while the dev server was away are stored once it is back", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask, isAwayDuring } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too");
      await valueAtLast(() => asksBeforeItCloses(page), false);
      await isAwayDuring(async () => {
        await person.sees("Disconnected");
        await person.write(" small");
        await sleep(timeForTwoTries);
      });
      await person.seesNoLonger("Disconnected");
      assert.equal(await valueAtLast(() => asksBeforeItCloses(page), false), false);
      await page.keyboard.press("Control+Enter");
      const { batches } = await ask({ word: "listen" });
      const [{ comments }] = batches as [{ comments: { text: string }[] }];
      assert.deepEqual(
        comments.map(({ text }) => text),
        ["Too small"],
      );
    });

    test("what is sent without a connection goes out once it is back", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask, isAwayDuring } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await valueAtLast(() => asksBeforeItCloses(page), false);
      await isAwayDuring(async () => {
        await person.sees("Disconnected\nReconnecting");
        await person.press("Send now");
        await person.sees("Not sent yet. Leave this page open.");
        await person.press("Send now");
      });
      const { batches } = await ask({ word: "listen" });
      const [{ comments }, ...others] = batches as [{ comments: { text: string }[] }];
      assert.deepEqual([comments.map(({ text }) => text), others], [["Too small"], []]);
      await person.seesNoLonger("Send now");
      await person.seesAllSent();
    });

    test("a mark is drawn also while the program does not answer", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, signal } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.seesKey("Point");
      signal("SIGSTOP");
      cleanUp.defer(() => signal("SIGCONT"));
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await person.seesKey("Hide this mark");
      const isDrawn = (): Promise<boolean> =>
        person.look((root) =>
          [...root.querySelectorAll(".marks .ink")].some((ink) => ink.checkVisibility()),
        );
      assert.equal(await valueAtLast(isDrawn, true), true);
      await person.sees("Reconnecting");
      assert.equal(await isDrawn(), true);
      await person.press("Point");
      assert.equal(await valueAtLast(() => cursorOn(page), "crosshair"), "crosshair");
    });

    test("words are stored also when many pages of the dev server are open", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const profile = await newProfile(kind, cleanUp);
      const { url } = await serveWithTool(cleanUp);
      for (let count = 1; count < morePagesThanConnections; count += 1) {
        const other = await profile.newPage();
        await other.goto(`${url}page`);
        await (await personAt(other)).sees("Offline");
      }
      const page = await profile.newPage();
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await person.seesKey("Send all");
      assert.equal(await valueAtLast(() => asksBeforeItCloses(page), false), false);
    });

    test("the page asks before it closes only while words are not stored", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      let isCut = false;
      await watchMessages(page, (_asked, pass, ofPage) => (isCut ? void ofPage.close() : pass()));
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too");
      await valueAtLast(() => asksBeforeItCloses(page), false);
      isCut = true;
      await person.write(" small");
      await person.sees("Not saved yet");
      assert.equal(await asksBeforeItCloses(page), true);
      isCut = false;
      assert.equal(await valueAtLast(() => asksBeforeItCloses(page), false), false);
    });

    test("the shortcut counts also in a frame of the page", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Offline");
      await page.evaluate(() => {
        const frame = document.createElement("iframe");
        frame.src = `${location.href}?inside`;
        document.body.append(frame);
      });
      const inside = page.frameLocator("iframe");
      await inside.locator("[data-screen-feedback]").waitFor({ state: "attached" });
      await inside.locator("#save").focus();
      await page.keyboard.press("Alt+Shift+F");
      assert.equal(await valueAtLast(() => cursorOn(page), "crosshair"), "crosshair");
    });

    test("a tab that is duplicated leaves the words of the first alone", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const first = await personAt(page);
      await pointAt(page, first, "#save");
      await first.write("Long words");
      await first.seesKey("Send all");
      const copied = await page.evaluate(() => ({ ...sessionStorage }));
      const other = await page.context().newPage();
      await other.addInitScript((values) => void Object.assign(sessionStorage, values), copied);
      await other.goto(page.url());
      const second = await personAt(other);
      await second.sees("Offline");
      await pointAt(other, second, "h1");
      await second.write("Other");
      await second.seesKey("Send all");
      await first.write(" stay");
      await valueAtLast(() => asksBeforeItCloses(page), false);
      await page.reload();
      const again = await personAt(page);
      await again.sees("Add");
      assert.equal(await again.words("Comment"), "Long words stay");
      assert.equal(await second.words("Comment"), "Other");
    });

    test("pictures of the page and large files reach the agent as they are", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask } = await serveWithTool(cleanUp);
      await page.goto(`${url}private/password`);
      const person = await personAt(page);
      await pointOn(page, person, 500, 30);
      await person.write("Look");
      await dropPlan(person);
      await person.sees("plan.csv");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      const { comment } = await ask({ word: "comments", comment: "c1" });
      const { files, screenshots } = comment as {
        readonly files: readonly [{ readonly path: string }];
        readonly screenshots: readonly [{ readonly marked: string }];
      };
      const content = readFileSync(files[0].path);
      assert.ok(
        content.equals(Buffer.from(Uint8Array.from({ length: 2_500_000 }, (_, at) => at % 251))),
      );
      const browser = page.context().browser() ?? assert.fail("The browser is gone.");
      const picture = await seePicture(browser, screenshots[0].marked);
      assert.equal(picture.count("#ff0000"), 0);
      assert.ok(picture.count("#0000ff") > 0);
    });

    test("a slow server lets no click through after the choice of a tool", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      let isSlow = false;
      await watchMessages(page, (_asked, pass) => {
        void (isSlow ? sleep(500).then(pass) : pass());
      });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.seesKey("Point");
      const save = page.locator("#save");
      await save.evaluate((key) =>
        key.addEventListener("click", () => key.setAttribute("data-pressed", "")),
      );
      isSlow = true;
      const { x, y } = (await save.boundingBox()) ?? assert.fail("It is not shown.");
      await person.press("Point");
      await page.mouse.click(x + 5, y + 5);
      await person.sees("Send now");
      assert.equal(await save.getAttribute("data-pressed"), null);
    });

    test("what the server refuses holds up nothing that follows", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask } = await serveWithTool(cleanUp);
      const isTooMuch = (asked: Asked): boolean =>
        asked.type === "keep" &&
        hasBody(asked.edit.item) &&
        textOf(asked.edit.item) === "Far too many words";
      await watchMessages(page, (asked, pass, ofPage) => {
        if (isTooMuch(asked)) {
          const { request } = asked as FromDocument;
          const told: ToDocument = { type: "outcome", request, outcome: { isDone: false } };
          ofPage.send(JSON.stringify(told));
        } else {
          pass();
        }
      });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await page.keyboard.insertText("Far too many words");
      await person.sees("Not saved");
      await page.keyboard.press("Control+A");
      await person.write("Too small");
      await person.seesNoLonger("Not saved");
      await page.keyboard.press("Control+Enter");
      const { batches } = await ask({ word: "listen" });
      assert.equal((batches as readonly unknown[]).length, 1);
    });
  });
}

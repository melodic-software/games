import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { BrowserContext, Page } from "playwright-core";

import { longestDoubleTapMilliseconds } from "../browser/second-tap.ts";
import { patienceMilliseconds } from "../core/deliver.ts";
import { goodTag, serveHosted, toolStands } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { heardBy } from "./fixtures/places.ts";
import { groupsOfParts } from "./fixtures/private-parts.ts";
import { handOverPicture } from "./fixtures/sample-adapter.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import type { SmallService } from "./fixtures/small-service.ts";
import { lastValue, valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, byTouch, nowhere } from "./fixtures/ways.ts";
import {
  asksBeforeItCloses,
  cursorOn,
  dropPicture,
  dropPlan,
  pointAt,
  pointOn,
} from "./fixtures/work-on-page.ts";
import { testThemes } from "./themes-in-each-browser.ts";

const phone = { width: 390, height: 844 };
const mostTriesOfABrowser = 20;
const lostAtEachTry = Array.from({ length: mostTriesOfABrowser }, () => "lost-answer" as const);

const automatic = goodTag.replace("data-issue-number", 'data-screenshots="auto" data-issue-number');

async function openHosted(kind: Kind, cleanUp: AsyncDisposableStack, tag = goodTag) {
  const site = await serveHosted(cleanUp, tag);
  const profile = await newProfile(kind, cleanUp);
  async function load(path: string, later = 0): Promise<{ page: Page; person: Person }> {
    const page = await profile.newPage();
    if (later > 0) {
      await page.clock.install({ time: Date.now() + later });
    }
    await page.goto(site.url + path);
    return { page, person: await personAt(page) };
  }
  async function open(path: string): Promise<{ page: Page; person: Person }> {
    const { page, person } = await load(path);
    await person.press("Feedback");
    await toolStands(page);
    await page.evaluate((milliseconds) => {
      const now = performance.now.bind(performance);
      performance.now = () => now() + milliseconds;
    }, longestDoubleTapMilliseconds);
    await person.press("Expand");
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
const refusals = {
  full: (): void => {
    const refuse = (): never => {
      throw new DOMException("Full", "QuotaExceededError");
    };
    Object.assign(IDBObjectStore.prototype, { add: refuse, put: refuse });
  },
  broken: (): void => {
    IDBDatabase.prototype.transaction = () => {
      throw new DOMException("Broken", "InvalidStateError");
    };
  },
};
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

async function pictureThatCame(service: SmallService, profile: BrowserContext) {
  const [{ bytesBase64 } = assert.fail("There is no picture.")] =
    service.entries[0]?.attachments ?? [];
  const browser = profile.browser() ?? assert.fail("The browser is gone.");
  return seePicture(browser, Buffer.from(bytesBase64, "base64"));
}
const partsUnderTheTool = groupsOfParts
  .flatMap(({ places }) => places.map(({ name }) => name))
  .filter((name) => name !== "dialogInRoot");
async function pressShow(page: Page): Promise<void> {
  const key = page.locator("#show");
  if ((await key.count()) > 0) {
    await key.click();
    await key.press("Enter");
  }
}

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`on a hosted page in ${kind}`, () => {
    test("an arrow that ends at the edge of a cell is shown", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      const ends = await page.evaluate(() => {
        const table = document.createElement("table");
        table.style.cssText =
          "position: fixed; left: 100px; top: 60.4px; border-collapse: collapse; font: 16px/1.43 serif";
        for (const words of ["Above", "Here", "Below"]) {
          const cell = table.insertRow().insertCell();
          cell.textContent = words;
          cell.style.width = "200px";
        }
        document.body.append(table);
        const { left, top, bottom } = table.rows[1]?.cells[0]?.getBoundingClientRect() ?? {
          left: 0,
          top: 0,
          bottom: 0,
        };
        return [top + 0.1, bottom - 0.1].map((y) => ({ x: left + 180, y, from: left + 20 }));
      });
      const shown = (): Promise<number> =>
        person.look((root) => root.querySelectorAll(".pin:not([hidden])").length);
      for (const [at, { x, y, from }] of ends.entries()) {
        await person.press("Arrow");
        await person.mayMark();
        await byMouse(
          page,
          [
            { x: from, y: y + (at === 0 ? 10 : -10) },
            { x, y },
          ],
          nowhere,
        );
        await person.sees("Add");
        await person.write("This one");
        await person.press("Add");
        assert.equal(await valueAtLast(shown, at + 1), at + 1);
      }
    });

    test("the details name the browser, not its whole line", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.press("Technical details that go along");
      const names = { chromium: /Chrom\w+ \d+/, firefox: /Firefox \d+/, webkit: /Safari \d+/ };
      const said = await person.look((root) => root.querySelector(".editor")?.textContent ?? "");
      assert.match(said, names[kind]);
      assert.doesNotMatch(said, /Mozilla/);
    });

    test("no part that scrolls is a stop for Tab", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await person.press("Add");
      await page.setViewportSize({ width: 1280, height: 170 });
      for (const key of ["Collapse", "Settings"]) {
        if (key === "Settings") {
          await person.press(key);
        }
        const isScrolling = (): Promise<boolean> =>
          person.look((root) =>
            [...root.querySelectorAll(".collapsible, .settings-body")].some(
              (one) => one.scrollHeight > one.clientHeight,
            ),
          );
        assert.equal(await lastValue(isScrolling, true), true, key);
        await person.goToKey(key);
        for (let left = 6; left > 0; left -= 1) {
          await page.keyboard.press("Tab");
          const isStop = await person.look(
            (root) => root.activeElement?.matches(".collapsible, .settings-body") ?? false,
          );
          assert.equal(isStop, false, `${6 - left + 1} after ${key}`);
        }
      }
    });

    test("a comment arrives once, also when the answer is lost", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service, loaded } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await person.sees("Your comments go to the people who make this page.");
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await person.sees("↵");
      service.faults.push(...lostAtEachTry);
      await page.keyboard.press("Control+Enter");
      await person.sees("Not delivered");
      await person.sees("Sending");
      service.faults.length = 0;
      await person.press("Try again");
      await person.seesNoLonger("Sending");
      await person.sees("Sent");
      const [first, ...others] = service.entries;
      assert.equal(others.length, 0);
      const { repository, targetNumber, pagePath, viewport } = first ?? {};
      assert.deepEqual([repository, targetNumber, pagePath], ["example/app", 12, "/page"]);
      assert.equal(viewport, "1280x800");
      assert.match(
        first?.message ?? "",
        /^Too small\n\nComment [0-9a-f]{12}\nAbout: #save, "\[Save\]"\nVersion: 3f2a91c\nBrowser: .+, light[^\n]*$/,
      );
      assert.deepEqual([first?.attachments, loaded.length], [undefined, 2], "no picture was taken");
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
      service.faults.push(...lostAtEachTry);
      await page.keyboard.press("Control+Enter");
      await person.sees("Not delivered");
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
      await person.seesNoLonger("Not delivered");
      assert.equal(service.entries.length, 1);
    });

    test("on a phone the sheet ends above the keyboard of the screen", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await page.setViewportSize(phone);
      await person.press("Whole page");
      const coverBy = (pixels: number): Promise<void> =>
        page.evaluate((covered) => {
          const height = { configurable: true, value: innerHeight - covered };
          Object.defineProperty(visualViewport, "height", height);
          visualViewport?.dispatchEvent(new Event("resize"));
        }, pixels);
      const ends = (): Promise<number[]> =>
        person.look((root) => {
          const { top = -1, bottom = -1 } =
            root.querySelector(".desk")?.getBoundingClientRect() ?? {};
          return [Math.min(0, Math.round(top)), Math.round(bottom)];
        });
      for (const covered of [0, 400, 0]) {
        await coverBy(covered);
        const wanted = [0, phone.height - covered];
        assert.deepEqual(await valueAtLast(ends, wanted), wanted);
      }
    });

    test("a collapsed panel says how a comment stands, and sends what is left", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load, service, pace } = await openHosted(kind, cleanUp);
      const { page, person } = await load("/page");
      await page.setViewportSize(phone);
      await person.press("Feedback");
      await toolStands(page);
      pace.milliseconds = 500;
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sending");
      await person.sees("Sent. Thank you.");
      assert.ok((await person.hears()).includes("Sent. Thank you."));

      await pointAt(page, person, "h1");
      await person.write("Too pale");
      await page.keyboard.press("Enter");
      await person.sees("Drafts: 1");
      await person.seesNoKey("Sort");
      await person.press("Send all");
      await person.sees("Sent. Thank you.");
      await person.seesNoKey("Send all");
      assert.equal(service.entries.length, 2);
    });

    test("the second tap of a double tap on the launcher does nothing", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load, profile } = await openHosted(kind, cleanUp);
      await profile.addInitScript(() => {
        performance.now = () => 1000;
      });
      const { page, person } = await load("/page");
      await page.setViewportSize(phone);
      await person.sees("Feedback");
      const heardBefore = await heardBy(page);
      const tap = { x: 330, y: 810 };
      await page.mouse.click(tap.x, tap.y);
      await toolStands(page);
      await person.seesKey("Pen");
      const latched = (): Promise<string[]> =>
        person.look((root) =>
          [...root.querySelectorAll('[aria-pressed="true"]')]
            .filter((one) => one.checkVisibility())
            .map((one) => one.ariaLabel ?? one.textContent),
        );
      const latchedBefore = await latched();
      for (const x of [290, 330, 370]) {
        await page.mouse.click(x, tap.y);
      }
      assert.deepEqual([await latched(), await heardBy(page)], [latchedBefore, heardBefore]);
      await person.seesNoKey("Collapse");
      await person.press("Point");
      assert.deepEqual(await latched(), ["Point", ...latchedBefore]);
    });

    test("the shortcut counts also while the tool loads", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load } = await openHosted(kind, cleanUp);
      const { page, person } = await load("/page");
      const mayLoad = Promise.withResolvers<void>();
      await page.route(/screen-feedback-[0-9a-f]{12}\.js/, async (route) => {
        await mayLoad.promise;
        await route.continue();
      });
      await person.press("Feedback");
      await person.sees("Loading");
      await page.keyboard.press("Alt+Shift+F");
      mayLoad.resolve();
      await toolStands(page);
      assert.equal(await valueAtLast(() => cursorOn(page), "crosshair"), "crosshair");
    });

    test(
      "the page does not hear that the shortcut is let go once the tool stands",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { load } = await openHosted(kind, cleanUp);
        const { page, person } = await load("/page");
        await person.sees("Feedback");
        const before = (await heardBy(page)).length;
        await page.keyboard.down("Alt");
        await page.keyboard.down("Shift");
        await page.keyboard.down("F");
        await toolStands(page);
        await page.keyboard.up("F");
        const heard = (await heardBy(page)).slice(before);
        assert.deepEqual(
          heard.filter((one) => / F$/.test(one)),
          [],
        );
      },
    );

    for (const [name, refuse] of Object.entries(refusals)) {
      test(`a comment goes out also when the storage of the browser is ${name}`, here, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { open, profile, service } = await openHosted(kind, cleanUp);
        await profile.addInitScript(refuse);
        const { page, person } = await open("/page");
        await pointAt(page, person, "#save");
        await person.write("Too small");
        await person.sees("This browser keeps nothing");
        await page.keyboard.press("Control+Enter");
        await person.sees("Sent. Thank you.");
        assert.deepEqual(
          service.entries.map(({ message }) => message.split("\n")[0]),
          ["Too small"],
        );
      });
    }

    test("a comment with two marks never has more pictures than it may", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service } = await openHosted(kind, cleanUp, automatic);
      const { page, person } = await open("/page");
      await pointAt(page, person, "#save");
      await person.write("Two");
      const title = (await page.locator("h1").boundingBox()) ?? assert.fail("There is no title.");
      await page.keyboard.down("Shift");
      await page.mouse.click(title.x + 5, title.y + 5);
      await page.keyboard.up("Shift");
      await person.goToKey("Comment");
      for (const _ of [1, 2, 3]) {
        await dropPicture(person);
      }
      await person.sees("At most 2 pictures fit here.");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent. Thank you.");
      const [{ message, attachments } = assert.fail("Nothing came.")] = service.entries;
      assert.equal(attachments?.length, 3);
      assert.doesNotMatch(message, /missing/);
    });

    test(
      "a person reads who gets the comments, and finds the place in the settings",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { open } = await openHosted(kind, cleanUp);
        const { page, person } = await open("/page");
        await person.sees("the people who make this page");
        await person.seesNoLonger("example/app");
        await person.seesNoLonger("private parts");
        await person.press("Whole page");
        await person.press("Take a screenshot");
        await person.sees("Passwords and private parts are blank.");
        await page.keyboard.press("Escape");
        await person.seesNoKey("Visible page");
        await person.press("Settings");
        await person.sees("example/app #12");
        const place = await person.look((root) => root.querySelector(".destination")?.textContent);
        assert.equal(place, "Comments on this page are written to example/app #12.");
      },
    );

    test("what is not sent outlives the page, and all windows know it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load, open, service } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await pointAt(page, person, "#save");
      await person.write("Too small");
      await page.keyboard.press("Enter");
      await person.sees("Draft");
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

    test("the service gets the kind, and the browser in which it was seen", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const tag = goodTag.replace(
        "data-version",
        'data-comment-kinds="fix=Fix, idea=Idea" data-version',
      );
      const { open, service } = await openHosted(kind, cleanUp, tag);
      const { page, person } = await open("/page");
      await pointAt(page, person, "#save");
      await person.press("Idea");
      await person.goToKey("Comment");
      await person.write("A bell");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      const { message = "" } = service.entries[0] ?? {};
      assert.match(message, /^A bell\n/);
      assert.match(message, /\nKind: idea\n/);
      assert.match(message, /\nBrowser: .+, light/);
    });

    test("a page loads a small launcher, and the tool when somebody wants it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load, loaded } = await openHosted(kind, cleanUp, automatic);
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
      assert.deepEqual(
        heard.filter((one) => !/ (Alt|Shift)$/.test(one)),
        [],
      );
      const picture = await valueAtLast(async () => loaded.length, 3);
      assert.equal(picture, 3, "what draws a picture comes with the first one");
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
      "what waits goes out when the tab is closed, and a later visit brings the rest, each once",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { load, open, service, pace, taken } = await openHosted(kind, cleanUp);
        const { page, person } = await open("/page");
        const all = ["One", "Two", "Three", "Four"];
        for (const words of all) {
          await person.press("Whole page");
          await person.write(words);
          await page.keyboard.press("Enter");
          await person.sees(words);
        }
        pace.milliseconds = 500;
        await person.press("Send all");
        await valueAtLast(async () => taken.length > 0, true);
        await page.close();
        const cutOffInFirefox = 1;
        const arrived = await lastValue(async () => taken.length, all.length);
        assert.ok(arrived >= all.length - (kind === "firefox" ? cutOffInFirefox : 0));

        const { page: next, person: soon } = await load("/page");
        await toolStands(next);
        const before = taken.length;
        await soon.sees("Sending");
        await soon.sees("Sending");
        assert.equal(taken.length, before);
        await next.close();

        pace.milliseconds = 0;
        const { page: last, person: later } = await load("/page", patienceMilliseconds);
        await toolStands(last);
        await later.sees("Sent. Thank you.");
        assert.equal(service.entries.length, all.length);
      },
    );

    test(
      "a picture of a strict page goes with a comment, and shows nothing private",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { open, service, profile } = await openHosted(kind, cleanUp, automatic);
        const { page, person } = await open("/strict");
        await page.evaluate(() => scrollTo(0, 60));
        await pointOn(page, person, 500, 30);
        await person.write("Look");
        await page.keyboard.press("Control+Enter");
        await person.sees("Sent");
        const picture = await pictureThatCame(service, profile);
        assert.equal(service.entries[0]?.attachments?.[0]?.filename, "picture-1.png");
        assert.deepEqual([picture.width, picture.height], [1280, 800]);
        assert.equal(picture.count("#ff0000"), 0);
        assert.ok(picture.count("#0000ff") > 0, "the rest can be seen");
        const ink = await person.look((root) =>
          getComputedStyle(root.host).getPropertyValue("--ink").trim(),
        );
        assert.ok(picture.count(ink) > 0, "the mark can be seen");
      },
    );

    test("a picture shows what is in a shadow root as the page does", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service, profile } = await openHosted(kind, cleanUp, automatic);
      const { page, person } = await open("/page");
      await page.evaluate(() => {
        const host = document.createElement("div");
        host.innerHTML = '<b slot="picture"></b>';
        host.attachShadow({ mode: "open" }).innerHTML = `<style>
          :host { --own: #00aaff }
          main { position: fixed; left: 700px; top: 400px; width: 200px; padding: 30px; background: var(--own) }
          ::slotted(b) { display: block; height: 40px; background: #ff00aa }
        </style><main><slot name="picture"></slot></main>`;
        document.body.append(host);
      });
      await pointOn(page, person, 500, 300);
      await person.write("Look");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      const picture = await pictureThatCame(service, profile);
      const [own, slotted] = ["#00aaff", "#ff00aa"].map((color) => picture.count(color));
      assert.deepEqual({ own, slotted }, { own: 260 * 100 - 200 * 40, slotted: 200 * 40 });
    });

    test("a page that shows a private part in spite of all gets no picture", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service } = await openHosted(kind, cleanUp, automatic);
      const { page, person } = await open("/stubborn");
      await pointOn(page, person, 500, 300);
      await person.write("Look");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent, but not all pictures: comment 1");
      assert.equal(service.entries[0]?.attachments, undefined);
      await person.sees("something private could not be hidden");
      assert.match(service.entries[0]?.message ?? "", /Pictures that are missing here: 1/);
    });

    test("the launcher takes no press from the page around it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { load } = await openHosted(kind, cleanUp);
      const { page } = await load("/page");
      await page.waitForSelector('[data-screen-feedback="launcher"]', { state: "attached" });
      const pressed = await page.locator("#save").evaluate((key) => {
        const { x, y, width, height } = key.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2)?.id;
      });
      assert.equal(pressed, "save");
    });

    test("a picture waits through a lost connection and a reload", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service, profile } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/page");
      await person.press("Whole page");
      await person.write("Look");
      await person.press("Take a screenshot");
      await person.sees("can be missing");
      await person.press("Visible page");
      const pictures = (): Promise<number> =>
        person.look((root) => root.querySelectorAll(".desk .writing-drop").length);
      assert.equal(await valueAtLast(pictures, 1), 1);
      await person.seesNoLonger("Saving file");
      assert.equal(await valueAtLast(() => asksBeforeItCloses(page), false), false);
      await page.reload();
      await toolStands(page);
      await profile.route("**/v1/intake", (route) => route.abort());
      await person.press("Send all");
      await person.sees("Not delivered");
      await profile.unroute("**/v1/intake");
      await person.press("Try again");
      await person.sees("Sent");
      const [entry, ...others] = service.entries;
      assert.equal(others.length, 0);
      assert.deepEqual(
        entry?.attachments?.map(({ filename }) => filename),
        ["picture-1.png"],
      );
    });

    test("a page that draws its own picture is not drawn by the tool", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service, profile } = await openHosted(kind, cleanUp);
      const { page, person } = await open("/game");
      async function takePicture(): Promise<void> {
        await person.press("Take a screenshot");
        await person.sees("can be missing");
        await person.press("Visible page");
      }
      await handOverPicture(page, undefined);
      await person.press("Whole page");
      await person.write("Look");
      await takePicture();
      await person.sees("Screenshot failed");
      await handOverPicture(page, "#663399");
      await takePicture();
      await person.seesNoLonger("Saving file");
      await person.press("Send all");
      await person.sees("Sent");
      const { width, height, count } = await pictureThatCame(service, profile);
      assert.ok(count("#663399") > 0.98 * width * height);
    });

    test(
      "a picture goes along without what cannot be seen in it, or not at all",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { open, service } = await openHosted(kind, cleanUp);
        const { page, person } = await open("/page");
        await pointAt(page, person, "#save");
        await person.write("Look");
        await person.goToKey("Comment");
        await person.look((root) => {
          const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"><script>1</script><rect width="8" height="6"/></svg>`;
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(new File([drawing], "plan.svg", { type: "image/svg+xml" }));
          dataTransfer.items.add(new File(["no browser opens this"], "photo.heic"));
          const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
          root.activeElement?.dispatchEvent(new DragEvent("drop", options));
        });
        await person.sees("Not added: photo.heic.");
        await person.seesNoLonger("Saving file");
        await page.keyboard.press("Control+Enter");
        await person.sees("Sent. Thank you.");
        const [{ attachments = [] } = assert.fail("Nothing came.")] = service.entries;
        assert.deepEqual(
          attachments.map(({ mimeType }) => mimeType),
          ["image/webp"],
        );
      },
    );

    test("only pictures can be added, and the tool says so", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service } = await openHosted(kind, cleanUp, automatic);
      service.takes.pictures = false;
      const { page, person } = await open("/page");
      await pointAt(page, person, "#save");
      await person.write("Look");
      await dropPlan(person);
      await person.sees("Only pictures can go with it.");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent, but not all pictures: comment 1");
      assert.deepEqual(
        service.entries.map(({ message }) => message.split("\n")[0]),
        ["Look"],
      );
    });

    testThemes(here, (cleanUp) => openHosted(kind, cleanUp));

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
      await person.sees("Sent");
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
      await person.press("Whole page");
      await person.write("One");
      await page.evaluate(() => document.querySelector("dialog")?.showModal());
      await page.waitForFunction(() => document.querySelector("dialog > [data-screen-feedback]"));
      await person.write(" two");
      assert.equal(await person.words("Comment"), "One two");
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
      const wrong = goodTag.replace("data-issue-number", "data-target");
      const { url } = await serveHosted(cleanUp, wrong);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const error = page.waitForEvent("pageerror");
      await page.goto(`${url}/page`);
      assert.match((await error).message, /no setting "target"/);
      assert.equal(await page.locator("[data-screen-feedback]").count(), 0);
    });
  });

  suite(`a picture of a hosted page in ${kind} shows nothing private`, { concurrency: 3 }, () => {
    for (const name of partsUnderTheTool) {
      test(name, here, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { load, service, profile } = await openHosted(kind, cleanUp, automatic);
        const documents: string[] = [];
        profile.on("request", (request) => {
          if (request.resourceType() === "document") {
            documents.push(request.url());
          }
        });
        const { page, person } = await load(`/private/${name}`);
        await pressShow(page);
        await person.press("Feedback");
        await toolStands(page);
        await pointOn(page, person, 600, 400);
        const loadedBefore = [...documents];
        await person.write("Look");
        await page.keyboard.press("Control+Enter");
        await person.sees("Sent");
        const picture = await pictureThatCame(service, profile);
        assert.equal(picture.count("#ff0000"), 0);
        assert.ok(picture.count("#0000ff") > 1000, "the rest can be seen");
        assert.deepEqual(documents, loadedBefore, "nothing has loaded again");
      });
    }
  });
}

async function openOnPhone(cleanUp: AsyncDisposableStack, kind: Kind = "chromium") {
  const { url } = await serveHosted(cleanUp);
  const profile = await newProfile(kind, cleanUp, {
    viewport: phone,
    hasTouch: true,
    isMobile: true,
  });
  const page = await profile.newPage();
  await page.goto(`${url}/page`);
  const person = await personAt(page);
  await person.press("Feedback");
  await toolStands(page);
  await page.waitForTimeout(longestDoubleTapMilliseconds);
  return { page, person };
}

for (const kind of ["chromium", "webkit"] as const) {
  test(`in ${kind} the words go into the comment, also where the sheet opens under the finger`, {
    skip: whyNot(kind),
    timeout: 60_000,
  }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openOnPhone(cleanUp, kind);
    await person.press("Point");
    await person.mayMark();
    await page.touchscreen.tap(195, 490);
    await person.sees("Add");
    const isHeadUnderFinger = await person.look((root) =>
      root.elementFromPoint(195, 490)?.matches(".docked > header"),
    );
    assert.ok(isHeadUnderFinger, "The head of the sheet, beside its keys and its grip.");
    await page.waitForTimeout(longestDoubleTapMilliseconds);
    await page.keyboard.type("Mend and dig");
    const words = await person.look((root) =>
      [...root.querySelectorAll("textarea")].flatMap(({ value }) => value || []),
    );
    assert.deepEqual(words, ["Mend and dig"]);
  });
}

test("a finger marks, and the console of the page stays empty", {
  skip: whyNot("chromium"),
  timeout: 60_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await openOnPhone(cleanUp);
  const warned: string[] = [];
  page.on("console", (said) => warned.push(said.text()));
  await person.press("Pen");
  await person.mayMark();
  await byTouch(
    page,
    [
      { x: 60, y: 80 },
      { x: 160, y: 120 },
      { x: 120, y: 200 },
    ],
    nowhere,
  );
  await person.sees("Add");
  assert.deepEqual(warned, []);
});

test("where nothing hovers, a key looks as before when its tap is over", {
  skip: whyNot("chromium"),
  timeout: 60_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person } = await openOnPhone(cleanUp);
  const looks = (): Promise<string[]> =>
    person.look((root) =>
      [...root.querySelectorAll(".desk button")].map(
        (key) => getComputedStyle(key).backgroundColor,
      ),
    );
  const before = await looks();
  await person.press("Pen");
  assert.notDeepEqual(await looks(), before);
  await person.press("Pen");
  await person.isOff("Pen");
  assert.deepEqual(await looks(), before);
});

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
  await person.sees("Draft");
  await page.reload();
  await toolStands(page);
  await person.press("Send all");
  await person.sees("Sent");
  assert.deepEqual([service.entries.length, errors], [1, []]);
});

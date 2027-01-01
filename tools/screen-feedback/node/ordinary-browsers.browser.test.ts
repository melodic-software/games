import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { BrowserContext, Page } from "playwright-core";

import { longestDoubleTapMilliseconds } from "../browser/second-tap.ts";
import { patienceMilliseconds } from "../core/deliver.ts";
import { textOf } from "../core/text.ts";
import type { Asked } from "../core/wire.ts";
import { goodTag, serveHosted } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { heardBy } from "./fixtures/places.ts";
import { groupsOfParts } from "./fixtures/private-parts.ts";
import { handOverPicture } from "./fixtures/sample-adapter.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import type { SmallService } from "./fixtures/small-service.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const toolStands = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => {
    const [host, ...others] = document.querySelectorAll<HTMLElement>("[data-screen-feedback]");
    return host?.dataset.screenFeedback === "tool" && others.length === 0;
  });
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
    await page.waitForTimeout(longestDoubleTapMilliseconds);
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
async function pointAt(page: Page, person: Person, selector: string): Promise<void> {
  await person.press("Point");
  const box = await page.locator(selector).boundingBox();
  await person.mark((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
}

async function pointOn(page: Page, person: Person, x: number, y: number): Promise<void> {
  await person.press("Point");
  await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
  await page.mouse.click(x, y);
  await person.sees("Add");
}
const dropPlan = (person: Person): Promise<unknown> =>
  person.look((root) => {
    const dataTransfer = new DataTransfer();
    const bytes = Uint8Array.from({ length: 2_500_000 }, (_, at) => at % 251);
    dataTransfer.items.add(new File([bytes], "plan.csv", { type: "text/csv" }));
    const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
    root.activeElement?.dispatchEvent(new DragEvent("drop", options));
  });

const dropPicture = (person: Person): Promise<unknown> =>
  person.look((root) => {
    const small =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const bytes = Uint8Array.from(atob(small), (letter) => letter.charCodeAt(0));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([bytes], "small.png", { type: "image/png" }));
    const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
    root.activeElement?.dispatchEvent(new DragEvent("drop", options));
  });
const cursorOn = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.body).cursor);
const asksBeforeItCloses = (page: Page): Promise<boolean> =>
  page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));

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

    test("a folded panel says how a comment stands, and sends what is left", here, async () => {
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

      const other = (await page.locator("h1").boundingBox()) ?? assert.fail("There is no title.");
      await person.mark(other.x + 5, other.y + 5);
      await person.write("Too pale");
      await page.keyboard.press("Enter");
      await person.sees("Not sent yet: 1");
      await person.seesNoKey("Say what you want");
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
      await person.sees("Pen");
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
      await person.seesNoKey("Fold");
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
          await person.press("Say what you want");
          await person.write(words);
          await page.keyboard.press("Enter");
          await person.sees(words);
        }
        pace.milliseconds = 500;
        await person.press("Send all");
        await person.sees("Waiting to go out");
        await page.close();
        const cutOffInFirefox = 1;
        const arrived = await valueAtLast(async () => taken.length, all.length);
        assert.ok(arrived >= all.length - (kind === "firefox" ? cutOffInFirefox : 0));

        const { page: next, person: soon } = await load("/page");
        await toolStands(next);
        const before = taken.length;
        await soon.sees("Sending");
        await soon.sees("Waiting to go out");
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
      await person.press("Say what you want");
      await person.write("Look");
      await person.press("Take a screenshot");
      await person.sees("can be missing");
      await person.press("Visible page");
      const pictures = (): Promise<number> =>
        person.look((root) => root.querySelectorAll(".desk .writing-drop").length);
      assert.equal(await valueAtLast(pictures, 1), 1);
      await person.seesNoLonger("Saving file");
      await page.reload();
      await toolStands(page);
      await profile.route("**/v1/intake", (route) => route.abort());
      await person.press("Send all");
      await person.sees("Not arrived yet");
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
      await person.press("Say what you want");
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

    test("only pictures can be added, and the tool says so", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, service } = await openHosted(kind, cleanUp, automatic);
      service.takes.pictures = false;
      const { page, person } = await open("/page");
      await pointAt(page, person, "#save");
      await person.write("Look");
      await dropPlan(person);
      await person.sees("Only PNG, JPEG and WebP pictures can go with it.");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent, but not all pictures: comment 1");
      assert.deepEqual(
        service.entries.map(({ message }) => message.split("\n")[0]),
        ["Look"],
      );
    });

    test("a hosted page keeps a copy of a theme and exports it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, profile } = await openHosted(kind, cleanUp);
      await profile.addInitScript(() => void Reflect.deleteProperty(window, "showSaveFilePicker"));
      const { page, person } = await open("/page");
      await person.press("Themes");
      await person.pressByKeyboard("More for Light");
      await person.pressByKeyboard("Duplicate");
      await person.sees("Saved: Light 2");
      await person.pressByKeyboard("More for Light 2");
      const saved = page.waitForEvent("download");
      await person.pressByKeyboard("Export");
      const file = await saved;
      assert.equal(file.suggestedFilename(), "light-2.json");
      const { name, values } = JSON.parse(readFileSync(await file.path(), "utf8"));
      const wanted = { palette: "own", colorScheme: "light" };
      assert.deepEqual({ name, values }, { name: "Light 2", values: wanted });
      await person.seesNoKey("Give to the repository");
    });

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
      await person.sees("Feedback tool: Disconnected");
      await person.seesNoLonger("Feedback tool: Disconnected");
      await page.keyboard.press("Control+Enter");
      const { batches } = await ask({ word: "listen" });
      const [{ id: batch }] = batches as [{ id: string }];
      await ask({ word: "ack", batch });
      await ask({ word: "reply", replies: [{ comment: "c1", status: "done", text: "Bigger" }] });
      await person.sees("Bigger");
      const comments = (await ask({ word: "comments" })).comments as readonly unknown[];
      assert.equal(comments.length, 1);
    });

    test("a program that was killed is noticed within five seconds", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, signal } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Agent: Offline");
      const begun = Date.now();
      signal("SIGKILL");
      await person.sees("Feedback tool: Disconnected");
      assert.ok(Date.now() - begun < 5000, `It took ${Date.now() - begun} ms.`);
      await person.sees("Agent: Offline");
    });

    test("what is sent to a program that hangs stays here, and arrives once", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask, signal } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too");
      await person.sees("Not sent");
      signal("SIGSTOP");
      cleanUp.defer(() => signal("SIGCONT"));
      await person.write(" small");
      await page.keyboard.press("Control+Enter");
      await person.sees("Feedback tool: Disconnected");
      assert.equal(await person.words("Comment"), "Too small");
      assert.equal(await asksBeforeItCloses(page), true);
      signal("SIGCONT");
      await person.seesNoLonger("Feedback tool: Disconnected");
      const { batches } = await ask({ word: "listen" });
      const [{ comments }, ...others] = batches as [{ comments: { text: string }[] }];
      assert.deepEqual([comments.map(({ text }) => text), others], [["Too small"], []]);
      const all = (await ask({ word: "comments" })).comments as readonly unknown[];
      assert.equal(all.length, 1);
    });

    test("the page asks before it closes only while words are not stored", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      await person.write("Too");
      await valueAtLast(() => asksBeforeItCloses(page), false);
      await page.route(/session/, (route, request) =>
        request.method() === "POST" ? route.abort() : route.continue(),
      );
      await person.write(" small");
      await person.sees("Not saved yet");
      assert.equal(await asksBeforeItCloses(page), true);
      await page.unroute(/session/);
      assert.equal(await valueAtLast(() => asksBeforeItCloses(page), false), false);
    });

    test("the shortcut counts also in a frame of the page", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Agent: Offline");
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
      await first.sees("Not sent");
      const copied = await page.evaluate(() => ({ ...sessionStorage }));
      const other = await page.context().newPage();
      await other.addInitScript((values) => void Object.assign(sessionStorage, values), copied);
      await other.goto(page.url());
      const second = await personAt(other);
      await second.sees("Agent: Offline");
      await pointAt(other, second, "h1");
      await second.write("Other");
      await second.sees("Not sent");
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
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Point");
      const save = page.locator("#save");
      await save.evaluate((key) =>
        key.addEventListener("click", () => key.setAttribute("data-pressed", "")),
      );
      await page.route(/session/, async (route) => {
        await sleep(500);
        await route.continue();
      });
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
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await pointAt(page, person, "#save");
      const isTooMuch = (asked: Asked | undefined): boolean =>
        asked?.type === "keep" && textOf(asked.edit.item) === "Far too many words";
      await page.route(/session/, (route, request) =>
        isTooMuch(JSON.parse(request.postData() ?? "{}"))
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

test("where nothing hovers, a key looks as before when its tap is over", {
  skip: whyNot("chromium"),
  timeout: 60_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url } = await serveHosted(cleanUp);
  const browser = (await newProfile("chromium", cleanUp)).browser() ?? assert.fail("It is gone.");
  const profile = await browser.newContext({ viewport: phone, hasTouch: true, isMobile: true });
  cleanUp.defer(() => profile.close());
  const page = await profile.newPage();
  await page.goto(`${url}/page`);
  const person = await personAt(page);
  await person.press("Feedback");
  await toolStands(page);
  await page.waitForTimeout(longestDoubleTapMilliseconds);
  const looks = (): Promise<string[]> =>
    person.look((root) =>
      [...root.querySelectorAll(".desk .keys button")].map(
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
  await person.sees("Not sent");
  await page.reload();
  await toolStands(page);
  await person.press("Send all");
  await person.sees("Sent");
  assert.deepEqual([service.entries.length, errors], [1, []]);
});

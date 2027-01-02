import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { BrowserContext, CDPSession, Frame, Page } from "playwright-core";

import { nameOfTool } from "../core/wire.ts";
import { openLoop } from "./fixtures/loop.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { type PictureSeen, seePicture } from "./fixtures/picture.ts";
import { groupsOfParts, sizeOfPart } from "./fixtures/private-parts.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { whyNoScreenshot } from "./for-agent/for-agent.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };

const showMessage = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const message = document.createElement("div");
    message.id = "message";
    message.style.cssText =
      "position: fixed; left: 40px; top: 40px; width: 90px; height: 30px; background: #ff00aa";
    document.body.append(message);
  });

test("each mark brings the page as it was then, without the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, ask, browser, site } = await openLoop(cleanUp);
  const page = await open("/game");
  const withoutTool = await browser.newPage();
  await withoutTool.goto(`${site}/game`);
  await Promise.all([page, withoutTool].map(showMessage));
  const before = await seePicture(browser, await withoutTool.screenshot());
  const person = await personAt(page);
  await person.press("Point");
  await person.mark(400, 300);
  const files = join((await run(["comments"])).answer.store, "files");
  await valueAtLast(async () => existsSync(files) && readdirSync(files).length, 2);
  await page.evaluate(() => document.querySelector("#message")?.remove());
  await person.write("What does it say?");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  const [picture, ...others] = (await ask({ word: "comments", comment: "c1" })).comment.screenshots;
  assert.equal(others.length, 0);
  assert.deepEqual(picture.viewport, { width: 1280, height: 720, pixelRatio: 1 });
  const unmarked = await seePicture(browser, picture.unmarked);
  assert.ok(unmarked.pixels.equals(before.pixels), "it is what was seen before the tool came");
  const marked = await seePicture(browser, picture.marked);
  const changed = marked.pixels.filter((one, at) => one !== before.pixels[at]).length;
  assert.ok(changed > 0 && changed < 4000, `only the mark is new: ${changed}`);
});

test(
  "the choices of a screenshot leave the tools where they are, and Escape closes only them",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoop(cleanUp);
    const page = await open("/page");
    await ask({ word: "set", scope: "user", name: "whileMarking", value: "stays" });
    const person = await personAt(page);
    const heightOfTools = (): Promise<number | undefined> =>
      person.look((root) => root.querySelector(".tools")?.getBoundingClientRect().y);
    const colors = await person.look((root) =>
      ["clip", "camera"].map((name) => {
        const key = root.querySelector(`.icon-${name}`)?.parentElement;
        return key && getComputedStyle(key).color;
      }),
    );
    assert.equal(colors[0], colors[1], "the icons of one row look alike");
    await person.press("Whole page");
    await person.press("Point");
    const before = await heightOfTools();
    await person.press("Take a screenshot");
    await person.press("Include marks");
    await person.press("Include marks");
    assert.equal(await heightOfTools(), before);
    await page.keyboard.press("Escape");
    await person.seesNoKey("Visible page");
    const focused = await person.look((root) => root.activeElement?.ariaLabel);
    assert.equal(focused, "Take a screenshot");
    await person.press("Take a screenshot");
    await page.mouse.click(20, 20);
    await person.sees("Send now");
    await person.seesNoKey("Visible page");
  },
);

async function pressByKeys(
  person: Person,
  page: Page,
  { name, by }: { readonly name: string; readonly by: "Tab" | "ArrowDown" },
): Promise<void> {
  for (let at = ""; !at.startsWith(name); ) {
    await page.keyboard.press(by);
    at = await person.look((root) => root.activeElement?.textContent ?? "");
  }
  await page.keyboard.press("Enter");
}

type Group = (typeof groupsOfParts)[number];
async function showAllPrivate(page: Page): Promise<void> {
  await page.waitForLoadState();
  const press = (): void => {
    const key = document.querySelector("#show");
    key?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    key?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    key?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  };
  const withKey = page.frames().filter((frame) => /shown|frameUnfinished/.test(frame.url()));
  await Promise.all(withKey.map((frame) => frame.evaluate(press)));
  const has = (ending: string): boolean =>
    page.frames().some((frame) => frame.url().endsWith(ending));
  const isBegun = async (): Promise<boolean> => !has("/frameUnfinished") || has("/unfinished");
  assert.equal(await valueAtLast(isBegun, true), true);
  await page.evaluate(() => new Promise((isCalm) => requestIdleCallback(isCalm)));
}
function partsSeen(places: Group["places"], { width, pixels }: PictureSeen): string[] {
  const isRed = (x: number, y: number): boolean =>
    pixels.readUInt32BE((y * width + x) * 4) === 0xff0000ff;
  return places
    .filter(({ x, y }) =>
      Array.from({ length: sizeOfPart.width * sizeOfPart.height }).some((_, at) =>
        isRed(x + (at % sizeOfPart.width), y + Math.floor(at / sizeOfPart.width)),
      ),
    )
    .map(({ name }) => name);
}

for (const { path, places } of groupsOfParts) {
  test(
    `no picture shows what is typed in secret, or what a page calls private: ${path}`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask, browser, site } = await openLoop(cleanUp);
      const withoutTool = await browser.newPage();
      await withoutTool.goto(`${site}${path}`);
      await showAllPrivate(withoutTool);
      const all = places.map(({ name }) => name);
      const seen = async (): Promise<string[]> =>
        partsSeen(places, await seePicture(browser, await withoutTool.screenshot()));
      assert.deepEqual(await valueAtLast(seen, all), all, "a person sees all of them");
      await withoutTool.close();

      const page = await open(path);
      const person = await personAt(page);
      await showAllPrivate(page);
      await person.press("Point");
      await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
      await page.mouse.click(60, 680);
      await person.sees("Add");
      await person.write("Look");
      await person.press("Send now");
      await person.sees("Sent");
      const [{ marked, unmarked, noScreenshot }] = (await ask({ word: "comments", comment: "c1" }))
        .comment.screenshots;
      assert.equal(noScreenshot, undefined);
      for (const path of [marked, unmarked]) {
        const picture = await seePicture(browser, path);
        assert.deepEqual(partsSeen(places, picture), []);
        assert.ok(picture.count("#0000ff") > 1000 * all.length, "the rest can be seen");
      }
      const left = await Promise.all(
        page
          .frames()
          .map((frame) =>
            frame.evaluate(() =>
              [...document.querySelectorAll("[style]")]
                .map((one) => one.getAttribute("style") ?? "")
                .filter((style) => /opacity: 0 |transition-property/.test(style)),
            ),
          ),
      );
      assert.deepEqual(left.flat(), [], "the page is as it was");
    },
  );
}

test("a picture waits for a frame that is slow to draw", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, browser } = await openLoop(cleanUp);
  const page = await open("/private/frameSlowToDraw");
  const person = await personAt(page);
  await person.press("Point");
  await person.mark(600, 400);
  await person.write("Look");
  await person.press("Send now");
  await person.sees("Sent");
  const [{ marked, unmarked }] = (await ask({ word: "comments", comment: "c1" })).comment
    .screenshots;
  for (const path of [marked, unmarked]) {
    const picture = await seePicture(browser, path);
    assert.equal(picture.count("#ff0000"), 0);
    assert.ok(picture.count("#0000ff") > 0, "the rest can be seen");
  }
});

test("a page is hidden for a moment only, and a doubt says so", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const driver = await page.context().newCDPSession(page);
  const worlds: { id: number; name: string }[] = [];
  driver.on("Runtime.executionContextCreated", ({ context }) => worlds.push(context));
  await driver.send("Runtime.enable");
  const hide = async (): Promise<unknown> => {
    const { result } = await driver.send("Runtime.evaluate", {
      contextId: worlds.find(({ name }) => name === "screen-feedback")?.id ?? assert.fail(),
      expression: `${nameOfTool}.hide(false)`,
      awaitPromise: true,
    });
    return result.value;
  };
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<p id="ann" data-private style="transition: all 1s">Ann</p>',
    );
    document.querySelector("#ann")?.addEventListener("transitionrun", () => {
      Reflect.set(globalThis, "hasMoved", true);
    });
  });
  const isSeen = (): Promise<boolean> =>
    page.evaluate(
      () => getComputedStyle(document.querySelector("#ann") ?? document.body).opacity === "1",
    );
  assert.equal(await hide(), true);
  assert.equal(await isSeen(), false);
  assert.equal(await valueAtLast(isSeen, true), true, "without a word of the program");
  assert.equal(await page.evaluate(() => Reflect.has(globalThis, "hasMoved")), false);

  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<style>#who, #who::picker(select) { appearance: base-select }</style>
      <select id="who" data-private><option id="first">Ann</select>`,
    );
  });
  await page.click("#who");
  assert.equal(await hide(), true);
  const inList = page.evaluate(
    () => getComputedStyle(document.querySelector("#first") ?? document.body).opacity,
  );
  assert.equal(await inList, "0", "an open list lies above its field");
  await page.evaluate(() => document.querySelector("#who")?.remove());

  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "stubborn";
    host.toggleAttribute("data-private", true);
    host.attachShadow({ mode: "open" }).innerHTML =
      "<style>:host { opacity: 1 !important }</style>Ann";
    document.body.append(host);
  });
  assert.equal(await hide(), false, "the component itself has the last word");
  await page.evaluate(() => document.querySelector("#stubborn")?.remove());
  await page.evaluate(() => document.startViewTransition(() => undefined).ready);
  assert.equal(await hide(), false, "the browser shows a picture from before");
});

async function hangNow(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const hangs = new Promise((resolve) => addEventListener("message", resolve, { once: true }));
    window.frames[0]?.postMessage("", "*");
    await hangs;
  });
}
async function hangWhenHiding(page: Page): Promise<void> {
  await page.frames()[1]?.evaluate(() => {
    const beginsToHide = new MutationObserver(() => {
      beginsToHide.disconnect();
      Reflect.get(globalThis, "hang")();
    });
    for (const host of document.querySelectorAll("[data-screen-feedback]")) {
      beginsToHide.observe(host, { attributeFilter: ["style"] });
    }
  });
}
for (const [when, letHang, late] of [
  ["that hangs", hangNow, "late-finding"],
  ["that begins to hang while the tool hides", hangWhenHiding, "late-hiding"],
] as const) {
  test(`a frame ${when} costs the picture and not the comment`, inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoop(cleanUp);
    const page = await open("/page");
    await page.evaluate(async () => {
      const frame = document.createElement("iframe");
      frame.src = `http://localhost:${location.port}/stuck`;
      const isThere = new Promise((there) => frame.addEventListener("load", there));
      document.body.append(frame);
      await isThere;
    });
    const person = await personAt(page);
    await person.press("Point");
    await person.mayMark();
    await page.evaluate(() => {
      const isHidden = new MutationObserver(() => Reflect.set(globalThis, "wasHidden", true));
      for (const host of document.querySelectorAll("[data-screen-feedback]")) {
        isHidden.observe(host, { attributeFilter: ["style"] });
      }
    });
    await letHang(page);
    await page.mouse.click(60, 60);
    await person.sees("Add");
    await person.write("Look");
    await person.press("Send now");
    await person.sees("Sent · No screenshot: the page did not answer in time.");
    const { text, screenshots } = (await ask({ word: "comments", comment: "c1" })).comment;
    assert.deepEqual([text, screenshots[0].noScreenshot], ["Look", whyNoScreenshot[late]]);
    await page.frames()[1]?.evaluate(() => undefined);
    const longEnoughToHide = 200;
    await page.waitForTimeout(longEnoughToHide);
    const wasHidden = await page.evaluate(() => Reflect.has(globalThis, "wasHidden"));
    assert.equal(wasHidden, false, "nothing is hidden for no picture");
  });
}

test("a strict page that scrolls shows neither secrets nor the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, browser } = await openLoop(cleanUp);
  const page = await open("/strict");
  const person = await personAt(page);
  await person.press("Point");
  await person.mayMark();
  const scrolling = await page.evaluateHandle(() => {
    const going = { isOver: false };
    let at = 0;
    const go = (): void => {
      at = (at + 7) % 1000;
      scrollTo(0, at);
      if (!going.isOver) {
        requestAnimationFrame(go);
      }
    };
    go();
    return going;
  });
  await person.mark(300, 300);
  await person.write("Look");
  await scrolling.evaluate((going) => {
    going.isOver = true;
  });
  await person.press("Send now");
  await person.sees("Sent");
  const [{ unmarked }] = (await ask({ word: "comments", comment: "c1" })).comment.screenshots;
  const picture = await seePicture(browser, unmarked);
  assert.equal(picture.count("#ff0000"), 0);
  assert.equal(picture.count("#0000ff") + picture.count("#ffffff"), 1280 * 720);
});

test(
  "an area is chosen with the keys too, and Escape gives up only the area",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask, browser } = await openLoop(cleanUp);
    const page = await open("/page");
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div style="position: absolute; inset: 0 0 auto; height: 3000px"></div>',
      );
    });
    const person = await personAt(page);
    await person.press("Point");
    await person.mark(60, 60);
    await person.write("Look");
    await person.press("Take a screenshot");
    await pressByKeys(person, page, { name: "Area", by: "ArrowDown" });
    await person.mayMark();
    for (const key of ["ArrowRight", "Space", "ArrowRight", "ArrowDown", "Space"]) {
      await page.keyboard.press(key);
    }
    await person.sees("area.png");
    assert.equal(await person.words("Comment"), "Look");

    await person.press("Take a screenshot");
    await person.press("Area");
    await page.keyboard.press("Escape");
    assert.equal(await person.words("Comment"), "Look");
    await person.press("Mark");
    await page.keyboard.press("Escape");
    assert.equal(await person.words("Comment"), "Look");

    await person.press("Take a screenshot");
    await person.press("Area");
    await page.mouse.click(700, 500);
    await person.sees("area.png\narea.png");
    await page.evaluate(() => scrollTo(0, 2000));
    await person.press("Take a screenshot");
    await person.press("This mark");
    await person.sees("The mark is outside of the window.");
    await person.press("Send now");
    await person.sees("Sent");
    const { files } = (await ask({ word: "comments", comment: "c1" })).comment;
    const { width, height } = await seePicture(browser, files[1].path);
    assert.deepEqual([width, height], [1280, 720], "no more than the person sees");
  },
);

test("a person adds a picture of a mark, of an area and of the page", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, browser } = await openLoop(cleanUp);
  const page = await open("/game");
  const person = await personAt(page);
  const drag = async (from: [number, number], to: [number, number]): Promise<void> => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to);
    await page.mouse.up();
  };
  const take = async (what: string): Promise<void> => {
    await person.press("Take a screenshot");
    await person.press(what);
  };
  await person.press("Whole page");
  await take("Area");
  await person.mayMark();
  await drag([100, 100], [200, 150]);
  await person.sees("area.png");
  await person.isOff("Point");
  await person.sees("Send all");
  await person.press("Point");
  await person.mayMark();
  await drag([300, 200], [500, 300]);
  await person.sees("Add");
  await take("This mark");
  await person.sees("mark.png");
  await take("Area");
  await drag([100, 100], [350, 260]);
  await person.sees("mark.png\narea.png");
  await person.press("Take a screenshot");
  await person.press("Include marks");
  await person.press("Visible page");
  await person.sees("page.png");
  await person.press("Send now");
  await person.sees("Sent");
  const ink = await person.look((root) =>
    getComputedStyle(root.host).getPropertyValue("--ink").trim(),
  );
  const { files, screenshots } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.equal(screenshots.length, 1, "an area is no mark");
  const seen = await Promise.all(
    files.map(async ({ name, path }: { name: string; path: string }) => {
      const picture = await seePicture(browser, path);
      return [name, picture.width, picture.height, picture.count(ink) > 0];
    }),
  );
  assert.deepEqual(seen, [
    ["area.png", 100, 50, false],
    ["mark.png", 248, 148, true],
    ["area.png", 250, 160, true],
    ["page.png", 1280, 720, false],
  ]);
});

test("the keys stay under the pointer while a picture arrives", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Point");
  await person.mark(60, 60);
  await person.press("Take a screenshot");
  await person.press("Visible page");
  const placeOfKeys = (): Promise<string> =>
    person.look((root) => {
      const keys = [...root.querySelectorAll(".editor button")].filter((one) =>
        one.checkVisibility(),
      );
      return keys.map((one) => `${one.textContent} ${one.getBoundingClientRect().y}`).join();
    });
  await person.sees("Saving file");
  const before = await placeOfKeys();
  await person.seesNoLonger("Saving file");
  assert.equal(await placeOfKeys(), before);
});

test("a picture stays with the comment it was taken for", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Point");
  await person.mark(60, 60);
  await person.write("One");
  await person.press("Take a screenshot");
  await person.press("Visible page");
  await page.keyboard.press("Control+Enter");
  await person.press("Point");
  await person.mark(300, 300);
  await person.write("Two");
  await person.press("Take a screenshot");
  await person.press("Area");
  await pressByKeys(person, page, { name: "Send now", by: "Tab" });
  await person.press("Point");
  await person.mark(500, 200);
  await person.write("Three");
  await page.keyboard.press("Control+Enter");
  await valueAtLast(async () => (await ask({ word: "comments" })).comments.length, 3);
  const found = await Promise.all(
    ["c1", "c2", "c3"].map(async (comment) => {
      const { text, files } = (await ask({ word: "comments", comment })).comment;
      return [text, files?.map(({ name }: { name: string }) => name)];
    }),
  );
  assert.deepEqual(found, [
    ["One", ["page.png"]],
    ["Two", undefined],
    ["Three", undefined],
  ]);
});

const failures: Readonly<Record<string, (t: TestContext, page: Page) => Promise<void>>> = {
  "a closed shadow root": async (t, page) => {
    const driver = Object.getPrototypeOf(await page.context().newCDPSession(page));
    const { send } = driver;
    t.mock.method(driver, "send", function (this: CDPSession, name: string, given?: object) {
      const isByTool = name === "DOM.resolveNode" && given && "executionContextId" in given;
      return isByTool ? Promise.reject(new Error("Gone")) : send.call(this, name, given);
    });
  },
  "a frame": async (t, page) => {
    const context = Object.getPrototypeOf(page.context());
    const { newCDPSession } = context;
    t.mock.method(context, "newCDPSession", function (this: BrowserContext, one: Page | Frame) {
      return "parentFrame" in one
        ? Promise.reject(new Error("Gone"))
        : newCDPSession.call(this, one);
    });
    await page.evaluate(async () => {
      const frame = document.createElement("iframe");
      frame.src = `http://localhost:${location.port}/private/password`;
      const isThere = new Promise((there) => frame.addEventListener("load", there));
      document.body.append(frame);
      await isThere;
    });
  },
};
for (const [what, fail] of Object.entries(failures)) {
  test(`there is no picture when the tool does not reach ${what}`, inBrowser, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/page");
    const person = await personAt(page);
    await fail(t, page);
    await person.press("Point");
    await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
    await page.mouse.click(60, 60);
    await person.sees("Add");
    await person.write("Look");
    await person.press("Send now");
    await person.sees("Sent · No screenshot: something private could not be hidden for sure.");
  });
}

suite("3D graphics in a page that takes the picture itself", () => {
  const green = "#00ff00";
  async function picturesOf3D(cleanUp: AsyncDisposableStack, isMoving: boolean) {
    const { url, ask } = await serveWithTool(cleanUp);
    const page = await (await newProfile("chromium", cleanUp)).newPage();
    await page.goto(`${url}next`);
    await page.evaluate((moves) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 400 });
      document.body.replaceChildren(canvas);
      const graphics = canvas.getContext("webgl2");
      const draw = (): void => {
        graphics?.clearColor(0, 1, 0, 1);
        graphics?.clear(graphics.COLOR_BUFFER_BIT);
        if (moves) {
          requestAnimationFrame(draw);
        }
      };
      draw();
    }, isMoving);
    const person = await personAt(page);
    await person.press("Point");
    await person.mark(300, 200);
    await person.write("Too bright");
    await page.keyboard.press("Control+Enter");
    await person.seesAllSent();
    const { comment } = (await ask({ word: "comments", comment: "c1" })) as {
      comment: { screenshots: [{ unmarked: string }] };
    };
    const browser = page.context().browser() ?? assert.fail("The browser is gone.");
    return seePicture(browser, comment.screenshots[0].unmarked);
  }
  test("what moves is in the picture", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { count } = await picturesOf3D(cleanUp, true);
    assert.ok(count(green) > 200_000, `${count(green)} pixels`);
  });
  test("what the browser has emptied is said in the picture", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { count } = await picturesOf3D(cleanUp, false);
    assert.equal(count(green), 0);
    assert.ok(count("#333333") > 2000, `${count("#333333")} pixels`);
  });
});

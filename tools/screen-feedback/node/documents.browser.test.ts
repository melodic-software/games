import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { CDPSession, Frame, Locator, Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };
const gap = 40;

async function middleOf(thing: Locator): Promise<Point> {
  const box = await thing.boundingBox();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
}

async function throughFrames(page: Page, selector: string): Promise<Point> {
  const [border, scale] = [5, 0.5];
  const placeOf = (frame: Frame, one: string): Promise<Point> =>
    frame.locator(one).evaluate((element) => {
      const { x, y } = element.getBoundingClientRect();
      return { x, y };
    });
  const [outermost, ...inner] = page.frames();
  let { x, y } = await placeOf(page.frames().at(-1) ?? page.mainFrame(), selector);
  for (const holder of [...inner.slice(0, -1).reverse(), outermost ?? page.mainFrame()]) {
    const place = await placeOf(holder, "iframe");
    x = place.x + (x + border) * scale;
    y = place.y + (y + border) * scale;
  }
  return { x: x + border, y: y + border };
}

test("a world that is handed over late, or anew, waits as well", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  const handOver = (name: string): Promise<void> =>
    page.evaluate((given) => {
      const log: string[] = Reflect.get(globalThis, "log") ?? [];
      const pause = (): (() => void) => {
        log.push(`${given} waits`);
        return () => log.push(`${given} goes on`);
      };
      Object.assign(globalThis, { log });
      Object.assign(globalThis, { screenFeedback: { pause } });
    }, name);

  await handOver("first");
  await person.press("Point");
  await person.seesKey("Point");
  await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
  await handOver("second");
  await page.keyboard.press("Escape");
  await person.isOff("Point");
  assert.deepEqual(await page.evaluate(() => Reflect.get(globalThis, "log")), [
    "first waits",
    "first goes on",
    "second waits",
    "second goes on",
  ]);
});

test("a mark in frames within frames has its editor beside it", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/nested");
  const person = await personAt(page);
  await page.frameLocator("iframe").frameLocator("iframe").locator("#save").waitFor();
  const save = await throughFrames(page, "#save");
  await run(["set", "windows.conversation.position", "mark"]);
  await person.press("Point");
  await person.mark(save.x, save.y);
  await person.isAt("Comment", save, gap);
  await person.write("Deep down");
  await page.keyboard.press("Control+Enter");
  const [{ comments }] = (await run(["listen"])).answer.batches;
  assert.equal(comments[0].page, page.url());
  assert.equal(comments[0].target[0].source, page.frames().at(-1)?.url());
  assert.equal(comments[0].about.match(/in the frame/g)?.length, 2);
});

test("the editor stays beside its mark, whatever moves on the page", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/prototype");
  const person = await personAt(page);
  await run(["set", "windows.conversation.position", "mark"]);
  const [outermost, inner] = page.frames();
  assert.ok(outermost && inner);
  const indent = (frame: Frame, pixels: number): Promise<void> =>
    frame.evaluate((much) => {
      document.body.style.marginLeft = `${much}px`;
    }, pixels);
  const save = inner.locator("#save");
  await person.press("Point");
  const marked = await middleOf(save);
  await person.mark(marked.x, marked.y);
  for (const [frame, pixels] of [
    [inner, 400],
    [outermost, 300],
    [inner, 40],
  ] as const) {
    await indent(frame, pixels);
    await person.isAt("Comment", await middleOf(save), gap);
  }

  await page.keyboard.press("Escape");
  await outermost.evaluate(() => {
    document.body.prepend(
      Object.assign(document.createElement("button"), { id: "own", textContent: "Own" }),
    );
  });
  const own = page.locator("#own");
  const before = await middleOf(own);
  await person.press("Point");
  await person.mark(before.x, before.y);
  await indent(outermost, 900);
  await person.isAt("Comment", await middleOf(own), gap);
});

test("a frame that a script touched before its page came can be marked", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/touched");
  const person = await personAt(page);
  await person.press("Point");
  const inner = page.frames().at(-1) ?? page.mainFrame();
  const save = await middleOf(inner.locator("#save"));
  await person.mark(save.x, save.y);
  assert.equal(await inner.evaluate(() => Reflect.get(globalThis, "world").isHeld), true);
});

test("of two frames alike only the one that was meant has the mark", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, site } = await openLoop(cleanUp);
  const page = await open("/designs?token=Marzipan");
  const person = await personAt(page);
  const [, first, second] = page.frames();
  assert.ok(first && second);
  const numbersIn = async (): Promise<string[][]> => {
    const inFrames = await Promise.all([first, second].map((frame) => personAt(page, frame)));
    await inFrames[1]?.showsNumbers();
    return Promise.all(inFrames.map((one) => one.numbers()));
  };
  await person.press("Point");
  const save = await middleOf(second.locator("#save"));
  await person.mark(save.x, save.y);
  await person.write("This one");
  await page.keyboard.press("Enter");
  await person.sees("Draft");
  assert.deepEqual(await numbersIn(), [[], ["1"]]);

  const said = [await run(["open", `${site}/next`]), await run(["comments"])];
  await person.press("Send all");
  await person.sees("Sent");
  said.push(await run(["listen"]), await run(["open", page.url()]));
  assert.match(said[2]?.answer.batches[0].comments[0].about, /in the frame .*:nth-of-type\(2\)$/);
  assert.equal(JSON.stringify(said).includes("Marzipan"), false);
});

test("a mark that was scrolled away has no number in the window", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/long");
  const person = await personAt(page);
  await person.press("Point");
  const save = await middleOf(page.locator("#save"));
  await person.mark(save.x, save.y);
  await person.write("Up here");
  await page.keyboard.press("Enter");
  await person.showsNumbers();
  await page.evaluate(() => scrollTo(0, 2000));
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  assert.deepEqual(await person.numbers(), []);
});

test("a page that builds itself anew does not lose the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await page.evaluate(() => document.querySelector("[data-screen-feedback]")?.remove());
  await person.sees("Feedback");
  assert.equal(await page.locator("[data-screen-feedback]").count(), 1);
});

test("a mark names its row, and nothing that the page calls private", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await page.evaluate(() => {
    const name = document.createElement("span");
    name.dataset.private = "";
    name.textContent = "Marzipan";
    name.ariaLabel = "Marzipan";
    document.querySelector("li:last-child")?.prepend(name);
  });
  await person.press("Point");
  const secret = await middleOf(page.locator("[data-private]"));
  await person.mark(secret.x, secret.y);
  await page.keyboard.press("Enter");
  const move = await middleOf(page.locator("li:last-child button"));
  await person.press("Point");
  await person.mark(move.x, move.y);
  await person.write("Which bay?");
  await page.keyboard.press("Control+Enter");
  const { answer } = await run(["listen"]);
  assert.match(answer.batches[0].comments[0].about, /, "Parcel 2 \[Move\]"$/);
  assert.equal(JSON.stringify(answer).includes("Marzipan"), false);
});

test("the tool also works above an open dialog, and stays when it closes", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/dialog");
  const person = await personAt(page);
  await page.click("#ask");
  await page.waitForFunction(() => document.querySelector("dialog > [data-screen-feedback]"));
  await person.press("Point");
  const yes = await middleOf(page.locator("#yes"));
  await person.mark(yes.x, yes.y);
  await person.write("No");
  await page.keyboard.press("Enter");
  await person.sees("Draft");
  await person.isOff("Point");
  await person.press("Whole page");
  await page.keyboard.press("Escape");
  const isOpen = await page.locator("dialog").evaluate((one: HTMLDialogElement) => one.open);
  assert.equal(isOpen, true, "Escape was meant for the tool");
  await page.click("#yes");
  await page.waitForFunction(() => document.querySelector("html > [data-screen-feedback]"));
  await person.press("Send all");
  await person.sees("Sent");
});

async function callsInWorldOfTool(
  driver: CDPSession,
): Promise<() => Promise<{ count: number; seconds: number }>> {
  const worlds: number[] = [];
  driver.on("Runtime.executionContextCreated", ({ context: { name, id } }) => {
    if (name === "screen-feedback") {
      worlds.push(id);
    }
  });
  await driver.send("Runtime.enable");
  const [contextId = assert.fail("The tool has no world of its own.")] = worlds;
  const count = (): void => {
    Reflect.set(globalThis, "calls", 0);
    for (const name of ["setTimeout", "setInterval", "requestAnimationFrame"] as const) {
      const usual = globalThis[name] as (
        act: (...given: unknown[]) => void,
        wait?: number,
      ) => number;
      Reflect.set(globalThis, name, (act: (...given: unknown[]) => void, wait?: number) =>
        usual((...given) => {
          Reflect.set(globalThis, "calls", Reflect.get(globalThis, "calls") + 1);
          act(...given);
        }, wait),
      );
    }
  };
  await driver.send("Runtime.evaluate", { expression: `(${count})()`, contextId });
  return async () => {
    const expression = "({ count: globalThis.calls, seconds: performance.now() / 1000 })";
    const { result } = await driver.send("Runtime.evaluate", {
      expression,
      contextId,
      returnByValue: true,
    });
    return result.value;
  };
}

test(
  "on a page that stands still nothing is drawn, and only the connection is checked",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, run } = await openLoop(cleanUp);
    const page = await open("/page");
    const person = await personAt(page);
    await person.press("Point");
    const save = await middleOf(page.locator("#save"));
    await person.mark(save.x, save.y);
    await person.write("Still");
    await page.keyboard.press("Enter");
    await person.sees("Draft");
    await run(["listen", "--timeout", "1"]);
    const driver = await page.context().newCDPSession(page);
    await driver.send("Performance.enable");
    const drawn = async (): Promise<number> => {
      const { metrics } = await driver.send("Performance.getMetrics");
      const of = (name: string): number => metrics.find((one) => one.name === name)?.value ?? 0;
      return of("LayoutCount") + of("RecalcStyleCount");
    };
    const calls = await callsInWorldOfTool(driver);
    await setTimeout(1000);
    const [drawnBefore, before] = [await drawn(), await calls()];
    await setTimeout(3000);
    const [drawnAfter, after] = [await drawn(), await calls()];
    assert.equal(drawnAfter, drawnBefore);
    const mostChecks = Math.ceil(after.seconds - before.seconds);
    const ran = after.count - before.count;
    assert.ok(ran > 0 && ran <= mostChecks, `${ran} ran, not 1 to ${mostChecks}`);
  },
);

test("a page that was open before keeps its state, and is left as it was", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { openedBefore, run } = await openLoop(cleanUp);
  const { page, answer } = await openedBefore("/page");
  assert.match(answer.limit, /reload/);
  const person = await personAt(page);
  await person.press("Point");
  await person.seesKey("Point");
  await run(["close"]);
  await page.waitForFunction(() => document.querySelector("[data-screen-feedback]") === null);
  await page.click("#save");
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "heard").at(-1)), "saved");
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "world").isHeld), false);
});

test("a mark in a frame says how the frame is called", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/next");
  await page.evaluate(() => {
    const said = '<p id="said" style="margin: 40px">Meet me at the dock</p>';
    document.body.innerHTML = ['name="bubbles" title="Bubbles"', 'name="cards"', ""]
      .map((names) => `<iframe ${names} srcdoc='${said}'></iframe>`)
      .join("");
  });
  const person = await personAt(page);
  const about: string[] = [];
  for (const [at, frame] of (await page.locator("iframe").all()).entries()) {
    const said = frame.contentFrame().locator("#said");
    await said.waitFor();
    await person.press("Point");
    const { x, y } = await middleOf(said);
    await person.mark(x, y);
    await person.write("Shorter");
    await page.keyboard.press("Control+Enter");
    await person.seesAllSent();
    about.push((await ask({ word: "comments", comment: `c${at + 1}` })).comment.about);
  }
  const named = [', iframe "Bubbles"', ', iframe "cards"', ""];
  assert.deepEqual(
    about,
    named.map(
      (name, at) =>
        `#said, "[Meet me at the dock]", in the frame html > body > iframe:nth-of-type(${at + 1})${name}`,
    ),
  );
  await page
    .locator("iframe")
    .first()
    .evaluate((frame) => {
      frame.setAttribute("title", "Other bubbles");
    });
  await person.press("Settings");
  const { place } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.equal(place, undefined, "a new title of the frame loses no mark");
});

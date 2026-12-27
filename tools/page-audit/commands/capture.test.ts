import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import type { Browser, Page } from "playwright-core";

import { chromium, scratch, stepsFrom, tryPage, withChromium } from "../node/fixtures/try-page.ts";
import type { PageVariants } from "../node/generated/page-variants.ts";

function sizeOf(picture: string): string {
  const header = readFileSync(picture).subarray(16, 24);
  return `${header.readUInt32BE(0)}x${header.readUInt32BE(4)}`;
}

const variantsFrom = (...variants: PageVariants["variants"]): PageVariants => ({
  format: "page-variants",
  version: 1,
  variants,
});

function reportGraphics(browser: Browser, gpu: object): Browser {
  const session = { send: async () => ({ gpu }), detach: async () => {} };
  return Object.assign(browser, { newBrowserCDPSession: async () => session });
}

describe("a page in a real browser", { concurrency: 3, ...withChromium }, () => {
  test("each picture step gives one picture at each size", async () => {
    const folder = join(scratch, "sizes");
    const { pictures, frameMilliseconds, errors } = await tryPage("playground.html", {
      folder,
      size: "800x600,640x480,800x600",
      steps: stepsFrom({ picture: "before" }, { click: "#play" }, { picture: "after" }),
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(
      pictures,
      ["800x600", "640x480"].flatMap((size) =>
        ["before", "after"].map((step) => ({
          file: join(folder, `${step}-${size}.png`),
          size,
          step,
        })),
      ),
    );
    for (const { file, size } of pictures) {
      assert.equal(sizeOf(file), size);
    }
    assert.ok(frameMilliseconds && frameMilliseconds.middle > 0);
    assert.ok(frameMilliseconds.middle <= frameMilliseconds.slowest);
  });

  for (const [how, card, together] of [
    ["together when drawn in software", undefined, 2],
    ["one after another with a graphics card", "Example Graphics 1000", 1],
  ] as const) {
    test(`sizes are taken ${how}`, async () => {
      const browsers: Browser[] = [];
      let most = 0;
      const gpu = {
        devices: [{ deviceString: card ?? "" }],
        featureStatus: { gpu_compositing: "enabled" },
        auxAttributes: { glRenderer: card ?? "SwiftShader" },
      };
      const watched: BrowserAdapter = {
        ...chromium,
        open: async (cleanUp) => {
          const browser = await chromium.open(cleanUp);
          browsers.push(browser);
          const { newContext } = browser;
          return Object.assign(reportGraphics(browser, gpu), {
            newContext: async (...given: Parameters<typeof newContext>) => {
              const context = await newContext.apply(browser, given);
              most = Math.max(most, browsers.flatMap((each) => each.contexts()).length);
              return context;
            },
          });
        },
      };
      await tryPage("playground.html", { browser: watched, size: "640x480,800x600" });
      assert.equal(most, together);
    });
  }

  test("no size pastes what another one copied", async () => {
    const { errors, pictures } = await tryPage("clipboard.html", {
      browser: chromium,
      size: "640x480,800x600,900x500",
      steps: stepsFrom(
        { click: "#from" },
        { press: "Control+c" },
        { wait: 500 },
        { click: "#to" },
        { press: "Control+v" },
        { waitFor: "#pasted" },
        { picture: "pasted" },
      ),
    });
    assert.deepEqual(errors, []);
    assert.equal(pictures.length, 3);
  });

  test("a size that fails does not stop the others, and all keep their order", async () => {
    const { errors, pictures } = await tryPage("wide-only.html", {
      patience: 4,
      size: "800x600,640x480,900x500",
      steps: stepsFrom({ click: "#wide" }, { picture: "wide" }),
    });
    assert.deepEqual(
      pictures.map(({ size }) => size),
      ["800x600", "900x500"],
    );
    assert.equal(errors.length, 3);
    assert.match(errors[0] ?? "", /^800 wide at /);
    assert.match(errors[1] ?? "", /^Step 1 \{"click":"#wide"\} failed at 640x480/);
    assert.match(errors[2] ?? "", /^900 wide at /);
  });

  test("all variants are taken in one start of the browser, each as a page of its own", async () => {
    const folder = join(scratch, "variants");
    const addresses: string[] = [];
    let starts = 0;
    const watched: BrowserAdapter = {
      ...chromium,
      open: async (cleanUp) => {
        starts += 1;
        const browser = await chromium.open(cleanUp);
        const { newContext } = browser;
        return Object.assign(reportGraphics(browser, { devices: [] }), {
          newContext: async (...given: Parameters<typeof newContext>) => {
            const context = await newContext.apply(browser, given);
            context.on("page", (page) =>
              page.on("framenavigated", (frame) => addresses.push(frame.url())),
            );
            return context;
          },
        });
      },
    };
    const { pictures, errors } = await tryPage("query-string.html?light=noon", {
      browser: watched,
      folder,
      steps: stepsFrom({ picture: "shown" }),
      variants: variantsFrom(
        { name: "front" },
        { name: "left", address: "turn=90&hide=hat,coat&light=dusk" },
        { name: "front-again" },
      ),
    });
    assert.deepEqual(errors, []);
    assert.equal(starts, 1);
    assert.deepEqual(
      addresses.map((each) => [...new URL(each).searchParams]),
      [
        [["light", "noon"]],
        [
          ["light", "dusk"],
          ["turn", "90"],
          ["hide", "hat,coat"],
        ],
        [["light", "noon"]],
      ],
    );
    assert.deepEqual(
      pictures,
      ["front", "left", "front-again"].map((variant) => ({
        file: join(folder, `shown-640x480-${variant}.png`),
        size: "640x480",
        step: "shown",
        variant,
      })),
    );
    const [front, left, again] = pictures.map(({ file }) => readFileSync(file).toString("hex"));
    assert.equal(front, again);
    assert.notEqual(front, left, "The address did not reach the page");
  });

  test("a variant whose sign never comes is named, and the others are taken", async () => {
    const { pictures, errors } = await tryPage("query-string.html", {
      patience: 6,
      steps: stepsFrom({ waitFor: "#drawn" }),
      variants: variantsFrom(
        { name: "front" },
        { name: "never", address: "unfinished=yes" },
        { name: "left", address: "turn=90" },
      ),
    });
    assert.deepEqual(
      pictures.map(({ variant }) => variant),
      ["front", "left"],
    );
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? "", /^never: Step 1 \{"waitFor":"#drawn"\} failed at 640x480\. /);
  });

  test("an error says which variants have it, unless all have it", async () => {
    const { errors } = await tryPage("query-string.html", {
      variants: variantsFrom(
        { name: "one", address: "turn=1&broken=yes" },
        { name: "two", address: "turn=2" },
        { name: "three", address: "turn=3&broken=yes" },
      ),
    });
    assert.equal(errors.length, 1);
    assert.match(
      errors[0] ?? "",
      /^one, three: The mast is broken at \S+query-string\.html:\d+:\d+$/,
    );
  });

  test("an error of all variants is told once, whatever their addresses", async () => {
    const { errors } = await tryPage("query-string.html?broken=yes", {
      patience: 5,
      steps: stepsFrom({ waitFor: "#missing" }),
      variants: variantsFrom(
        { name: "front" },
        { name: "left", address: "turn=90&hide=hat,coat" },
        { name: "right", address: "turn=270" },
      ),
    });
    assert.equal(errors.length, 2);
    assert.match(
      errors[0] ?? "",
      /^The mast is broken at \S+query-string\.html\?broken=yes:\d+:\d+$/,
    );
    assert.match(errors[1] ?? "", /^Step 1 \{"waitFor":"#missing"\} failed at 640x480\. /);
  });

  test("the first step waits for as long as asked", async () => {
    const { errors } = await tryPage("slow-start.html", {
      wait: 1_200,
      steps: stepsFrom({ press: "a" }),
    });
    assert.deepEqual(errors, []);
  });

  test("errors of the page are told once each, with their place", async () => {
    const { errors, pictures } = await tryPage("broken.html", { size: "640x480,800x600" });
    assert.equal(pictures.length, 2);
    assert.equal(errors.length, 3);
    assert.match(errors.join("\n"), /404.*missing\.png/);
    assert.match(errors.join("\n"), /The ship has no engine at .*broken\.js:3/);
    assert.match(errors.join("\n"), /The wing fell off late at .*broken\.js/);
  });

  for (const [what, page, different, reason] of [
    [
      "never opens",
      "",
      { url: "http://localhost:1/", patience: 1 },
      /Could not open http:\/\/localhost:1\//,
    ],
    ["freezes", "stuck.html", { patience: 2 }, /^The page stopped answering/],
    ["freezes after an answer", "stuck.html#after-an-answer", { patience: 1 }, /^The page stopped/],
    [
      "freezes at a key",
      "stuck.html#at-a-key",
      { patience: 5, steps: stepsFrom({ press: "a" }) },
      /^Step 1 \{"press":"a"\} failed at 640x480. The page stopped answering/,
    ],
    [
      "lacks what a step needs",
      "playground.html",
      { patience: 5, steps: stepsFrom({ click: "#missing" }) },
      /Step 1 \{"click":"#missing"\} failed at 640x480/,
    ],
  ] as const) {
    test(`a page that ${what} is an answer, not a crash`, async () => {
      assert.match((await tryPage(page, different)).errors[0] ?? "", reason);
    });
  }

  test("saving a picture does not count as a slow frame", async (t) => {
    const stall = 1_500;
    const stalling: BrowserAdapter = {
      ...chromium,
      open: async (cleanUp) => {
        const browser = await chromium.open(cleanUp);
        const page = await browser.newPage();
        const { screenshot } = page;
        t.mock.method(Object.getPrototypeOf(page), "screenshot", async function (this: Page) {
          await this.evaluate(async (milliseconds) => {
            await new Promise(requestAnimationFrame);
            const end = performance.now() + milliseconds;
            while (performance.now() < end) {}
          }, stall);
          return screenshot.call(this);
        });
        return browser;
      },
    };
    const { pictures, frameMilliseconds } = await tryPage("playground.html", {
      browser: stalling,
      steps: stepsFrom({ picture: "stalled" }),
    });
    assert.equal(pictures.length, 1);
    assert.ok(frameMilliseconds && frameMilliseconds.slowest < stall / 2);
  });

  test("a page believes that it locked the mouse, and the real one stays free", async () => {
    const { errors, pictures } = await tryPage("pointer-lock.html", {
      patience: 5,
      steps: stepsFrom(
        { click: "#lock" },
        { waitFor: "#locked" },
        { press: "Escape" },
        { waitFor: "#released" },
        { picture: "paused" },
      ),
    });
    assert.deepEqual(errors, []);
    assert.equal(pictures.length, 1);
  });

  test("drawing in software is a warning, or refused where a graphics card is the point", async () => {
    const inSoftware: BrowserAdapter = {
      ...chromium,
      open: async (cleanUp) => reportGraphics(await chromium.open(cleanUp), { devices: [] }),
    };
    const { graphicsCard, warnings } = await tryPage("playground.html", { browser: inSoftware });
    assert.equal(graphicsCard, null);
    assert.match(warnings.join(), /Drawn in software/);
    const folder = join(scratch, "refused");
    const browser = { ...inSoftware, needsGraphicsCard: true };
    await assert.rejects(tryPage("playground.html", { folder, browser }), {
      message: /is drawing in software/,
      exitCode: 3,
    });
    assert.equal(existsSync(folder), false);
  });
});

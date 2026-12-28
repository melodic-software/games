import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import type { Browser, BrowserContext, CDPSession } from "playwright-core";

import {
  chromium,
  chromiumWith,
  scratch,
  stepsFrom,
  tryPage,
  withChromium,
} from "../node/fixtures/try-page.ts";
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

const reportGraphics = (gpu: object) => ({
  newBrowserCDPSession: async () =>
    ({ send: async () => ({ gpu }), detach: async () => {} }) as unknown as CDPSession,
});

const watchContexts = (browser: Browser, see: (context: BrowserContext) => unknown) => ({
  newContext: async (...given: Parameters<Browser["newContext"]>) => {
    const context = await browser.newContext(...given);
    await see(context);
    return context;
  },
});

// Why: Windows reaches a port that WSL just opened a little later than WSL itself.
const reachingLate = (refusals: number) =>
  chromiumWith((browser) => {
    let left = refusals;
    return watchContexts(browser, (context) =>
      context.route("**/playground.html", (route) => {
        left -= 1;
        return left < 0 ? route.continue() : route.abort("connectionrefused");
      }),
    );
  });

describe("a page in a real browser", { concurrency: 4, ...withChromium }, () => {
  test("an error of all variants is told once, whatever their addresses", async () => {
    const { errors } = await tryPage("query-string.html?broken=yes", {
      patience: 3,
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

  test("a browser that reaches the server later than this computer does is waited for", async () => {
    const { errors, pictures } = await tryPage("playground.html", { browser: reachingLate(3) });
    assert.deepEqual(errors, []);
    assert.equal(pictures.length, 1);
  });

  test("a browser that never reaches the server is told when patience ends", async () => {
    const browser = reachingLate(Number.POSITIVE_INFINITY);
    const { errors, pictures } = await tryPage("playground.html", { browser, patience: 1 });
    assert.deepEqual(pictures, []);
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? "", /^Could not open \S+playground\.html\..*ERR_CONNECTION_REFUSED/);
  });

  test("an interruption after a refusal does not hide the refusal", async () => {
    const messages = ["net::ERR_CONNECTION_REFUSED at the port"];
    const browser = chromiumWith((real) =>
      watchContexts(real, (context) =>
        context.on("page", (page) => {
          page.goto = async () => {
            throw new Error(messages.shift() ?? "is interrupted by another navigation");
          };
        }),
      ),
    );
    const { errors } = await tryPage("playground.html", { browser, patience: 1 });
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? "", /^Could not open .*ERR_CONNECTION_REFUSED at the port$/);
  });

  test("a size that fails does not stop the others, and all keep their order", async () => {
    const { errors, pictures } = await tryPage("wide-only.html", {
      patience: 6,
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
      const open = new Set<BrowserContext>();
      let most = 0;
      const gpu = {
        devices: [{ deviceString: card ?? "" }],
        featureStatus: { gpu_compositing: "enabled" },
        auxAttributes: { glRenderer: card ?? "SwiftShader" },
      };
      const watched = chromiumWith((browser) => ({
        ...reportGraphics(gpu),
        ...watchContexts(browser, (context) => {
          open.add(context);
          context.on("close", () => open.delete(context));
          most = Math.max(most, open.size);
        }),
      }));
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

  test("all variants are taken in one start of the browser, each as a page of its own", async () => {
    const folder = join(scratch, "variants");
    const addresses: string[] = [];
    let starts = 0;
    const watched = chromiumWith((browser) => {
      starts += 1;
      return {
        ...reportGraphics({ devices: [] }),
        ...watchContexts(browser, (context) =>
          context.on("page", (page) =>
            page.on("framenavigated", (frame) => addresses.push(frame.url())),
          ),
        ),
      };
    });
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

  test("the first step waits for as long as asked", async () => {
    const { errors } = await tryPage("slow-start.html", {
      wait: 1_200,
      steps: stepsFrom({ press: "a" }),
    });
    assert.deepEqual(errors, []);
  });

  test("errors of the page are told once each, with their place", async () => {
    const { errors, pictures } = await tryPage("broken.html", {
      size: "640x480,800x600",
      measureMilliseconds: undefined,
    });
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
    [
      "freezes",
      "stuck.html",
      { patience: 3, measureMilliseconds: undefined },
      /^The page stopped answering/,
    ],
    ["freezes after an answer", "stuck.html#after-an-answer", { patience: 3 }, /^The page stopped/],
    [
      "freezes at a key",
      "stuck.html#at-a-key",
      { patience: 3, steps: stepsFrom({ press: "a" }) },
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

  test("saving a picture does not count as a slow frame", async () => {
    const stall = 1_500;
    const stalling = chromiumWith((browser) =>
      watchContexts(browser, (context) =>
        context.on("page", (page) => {
          const screenshot = page.screenshot.bind(page);
          page.screenshot = async (...given) => {
            await page.evaluate(async (milliseconds) => {
              await new Promise(requestAnimationFrame);
              const end = performance.now() + milliseconds;
              while (performance.now() < end) {}
            }, stall);
            return screenshot(...given);
          };
        }),
      ),
    );
    const { pictures, frameMilliseconds } = await tryPage("playground.html", {
      browser: stalling,
      measureMilliseconds: undefined,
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
    const inSoftware = chromiumWith(() => reportGraphics({ devices: [] }));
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

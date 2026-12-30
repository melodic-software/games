import assert from "node:assert/strict";
import { test } from "node:test";

import { browserNamed } from "@melodic-software/browser-launcher";
import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import type { PersonSession, Push } from "../core/contracts.ts";
import { putToolInto } from "./documents.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { keepVersions } from "./versions.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
const names = { ask: "ask", hear: "hear", world: "world" };
// Why: each version that ran is written down here, because a new page has no elements yet and this outlives it.
const begins = 'window.name += " " + VERSION;';
const opens = 'ask(JSON.stringify({ type: "open", isLate: false, request: "1" }));';
const toolThat = (hears: string): string =>
  `${begins} globalThis.hear = (text) => { const { push } = JSON.parse(text); ${hears}; return VERSION; }; ${opens}`;
const good = toolThat("");
const failsAtFirstLook = toolThat(
  'if (push?.type === "session-state") throw new Error("at the first look")',
);
const failsWithoutError = toolThat('if (push?.type === "session-state") throw "no error"');
const failsLater = toolThat('if (push?.type === "frame-moved") throw new Error("later")');

const firstLook = { type: "session-state" } as Push;

interface Window {
  readonly page: Page;
  readonly versions: ReturnType<typeof keepVersions>;
  opened(): Promise<(push: Push) => void>;
}
async function openWindow(cleanUp: AsyncDisposableStack, first: string): Promise<Window> {
  const waiting: ((push: Push) => void)[] = [];
  let came = Promise.withResolvers<void>();
  const person = {
    open(hear) {
      waiting.push(hear);
      came.resolve();
    },
    loaded: () => undefined,
  } as Partial<PersonSession> as PersonSession;
  const versions = keepVersions(() => void tab.renew());
  versions.saved(first);
  const browser = await (await browserNamed("local-chromium")).open(cleanUp);
  const page = await browser.newPage();
  const tab = await putToolInto(
    page,
    { ...versions, names, world: "" },
    { person, used: () => undefined, shown: () => undefined },
  );
  return {
    page,
    versions,
    async opened() {
      while (waiting.length === 0) {
        await came.promise;
        came = Promise.withResolvers();
      }
      return waiting.shift() as (push: Push) => void;
    },
  };
}
async function problemIs({ versions }: Window, expected: RegExp): Promise<void> {
  await valueAtLast(async () => expected.test(String(versions.problem())), true);
  assert.match(String(versions.problem()), expected);
}
const ranIn = (page: Page): Promise<string> => page.evaluate(() => window.name.trim());

test(
  "a version that fails is told, also when the one before it shows itself only then",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const window = await openWindow(cleanUp, good);
    const { page, versions, opened } = window;
    (await opened())(firstLook);
    versions.saved(failsAtFirstLook);
    (await opened())(firstLook);
    await problemIs(window, /has the version before it.*at the first look/);
    (await opened())(firstLook);
    assert.equal(await ranIn(page), "1 2 1");
  },
);

test(
  "a version that has worked comes back again, also before it could show itself anew",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const window = await openWindow(cleanUp, good);
    const { page, versions, opened } = window;
    (await opened())(firstLook);
    await valueAtLast(() => ranIn(page), "1");
    versions.saved(failsAtFirstLook);
    (await opened())(firstLook);
    await opened();
    versions.saved(failsWithoutError);
    (await opened())(firstLook);
    await problemIs(window, /has the version before it/);
    (await opened())(firstLook);
    assert.equal(await ranIn(page), "1 2 1 3 1");
  },
);

test("a new version is not blamed for what the one before it throws", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, versions, opened } = await openWindow(cleanUp, failsLater);
  const hears = await opened();
  hears(firstLook);
  await valueAtLast(() => ranIn(page), "1");
  hears({ type: "frame-moved" });
  versions.saved(good);
  (await opened())(firstLook);
  assert.equal(await ranIn(page), "1 2");
  assert.equal(versions.problem(), undefined);
});

test("after two saves at once, the next page gets the last one alone", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, versions, opened } = await openWindow(cleanUp, good);
  await opened();
  versions.saved(good);
  versions.saved(good);
  await opened();
  await opened();
  assert.equal(
    await valueAtLast(async () => {
      await page.evaluate(() => {
        window.name = "";
      });
      await page.reload();
      return ranIn(page);
    }, "3"),
    "3",
  );
});

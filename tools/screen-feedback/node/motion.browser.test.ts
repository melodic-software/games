import assert from "node:assert/strict";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { silentFilm } from "./fixtures/silent-film.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};

const moving = `<style>@keyframes go { to { translate: 9000px } }
  .goes { animation: go 60s linear; width: 9px; height: 9px } .endless { animation-iteration-count: infinite }</style>
  <h1>Harbor</h1><i id="css" class="goes" style="display: block"></i><i id="js" style="display: block">Ship</i>
  <svg width="100" height="9"><rect width="9" height="9"><animate attributeName="x" to="9000" dur="60s"/></rect></svg>
  <video muted loop></video><div id="shadow"></div><p id="later"></p>`;

const whereAll = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const inShadow = document.querySelector("#shadow")?.shadowRoot?.querySelector("i");
    const all = ["#css", "#js", "#later"].map((one) => document.querySelector(one));
    return [
      ...[...all, inShadow].map((one) => one?.getBoundingClientRect().x ?? 0),
      document.querySelector("video")?.currentTime ?? 0,
      document.querySelector("svg")?.getCurrentTime() ?? 0,
    ];
  });
const framesLater = (page: Page): Promise<unknown> =>
  page.evaluate(async () => {
    const frame = (): Promise<unknown> => new Promise(requestAnimationFrame);
    await frame();
    await new Promise((over) => setTimeout(over, 150));
    await frame();
    await frame();
  });
async function whatMoves(page: Page): Promise<boolean[]> {
  const before = await whereAll(page);
  await framesLater(page);
  const after = await whereAll(page);
  return before.map((one, at) => one !== after[at]);
}

test("what moves stands still while somebody points, and then goes on", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await page.evaluate(
    async ({ html, film }) => {
      document.body.innerHTML = html;
      const go = [{ translate: "0" }, { translate: "9000px" }];
      document.querySelector("#js")?.animate(go, { duration: 60_000, playbackRate: 2 } as object);
      const root = document.querySelector("#shadow")?.attachShadow({ mode: "open" });
      if (root) {
        root.innerHTML = '<i style="display: block">In</i>';
        root.querySelector("i")?.animate(go, 60_000);
      }
      const video = document.querySelector("video");
      if (video) {
        video.src = film;
        await video.play();
      }
    },
    { html: moving, film: silentFilm() },
  );
  const all = [true, true, false, true, true, true];
  const none = all.map(() => false);
  assert.deepEqual(await whatMoves(page), all);
  await person.press("Point");
  await person.mayMark();
  assert.deepEqual(await whatMoves(page), none);
  await page.evaluate(() => {
    document.querySelector("#later")?.classList.add("goes", "endless");
  });
  await framesLater(page);
  assert.deepEqual(await whatMoves(page), none);

  await ask({ word: "set", scope: "user", name: "pause", value: false });
  const withLater = all.map(() => true);
  assert.deepEqual(await valueAtLast(() => whatMoves(page), withLater), withLater);
  await ask({ word: "set", scope: "user", name: "pause", value: true });
  assert.deepEqual(await valueAtLast(() => whatMoves(page), none), none);
  await page.keyboard.press("Escape");
  await person.isOff("Point");
  assert.deepEqual(await whatMoves(page), withLater);
  await person.press("Whole page");
  await person.write("Slower");
  assert.deepEqual(await valueAtLast(() => whatMoves(page), none), none);
  await page.keyboard.press("Escape");
  assert.deepEqual(await valueAtLast(() => whatMoves(page), withLater), withLater);
});

test("a page that loads while somebody points still comes into view", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/fades-in");
  await (await personAt(page)).press("Point");
  await page.reload();
  const opacity = (): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.body).opacity);
  assert.equal(await valueAtLast(opacity, "1"), "1");
  await (await personAt(page)).mayMark();
});

test("a mark on a film stops it, and belongs to its time", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await page.evaluate((html) => {
    document.body.innerHTML = html;
  }, `<h1>Film</h1><div style="position: relative; width: 320px"><video id="film" muted src="${silentFilm()}" style="display: block; width: 320px; height: 180px; background: #345"></video><div style="position: absolute; inset: 0"></div></div>`);
  const film = page.locator("#film");
  const isAt = (seconds: number): Promise<unknown> =>
    page.waitForFunction(
      (wanted) => Math.abs((document.querySelector("video")?.currentTime ?? 0) - wanted) < 0.02,
      seconds,
    );
  await film.evaluate(async (one: HTMLVideoElement) => {
    one.currentTime = 2;
    await one.play();
  });
  const isStopped = (): Promise<boolean> => film.evaluate((one: HTMLVideoElement) => one.paused);
  await person.press("Point");
  const { x = 0, y = 0 } = (await film.boundingBox()) ?? {};
  await person.mark(x + 160, y + 90);
  assert.equal(await isStopped(), true);
  const time = await film.evaluate((one: HTMLVideoElement) => one.currentTime);
  await person.write("Here");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  await person.shows(["1"]);
  await page.keyboard.press("Escape");
  await person.isOff("Point");
  assert.equal(await isStopped(), false, "it goes on");
  await film.evaluate((one: HTMLVideoElement) => {
    one.pause();
    one.currentTime = 5;
  });
  await person.shows([]);
  await person.press("Show the place");
  await isAt(time);
  await person.shows(["1"]);
  await person.press("Send all");
  await person.sees("Sent");
  await person.seesNoLonger("Not sent");
  const { comments } = await ask({ word: "comments" });
  assert.equal(comments[0].about, `a point in #film at ${Number(time.toFixed(2))} s`);
});

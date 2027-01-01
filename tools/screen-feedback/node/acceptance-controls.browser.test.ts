import assert from "node:assert/strict";
import { test } from "node:test";

import type { BrowserContext, Page } from "playwright-core";

import { marked, runOn } from "./fixtures/acceptance.ts";
import { serveHosted } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

interface Built {
  readonly holder: "body" | "html";
  readonly isPopover: boolean;
  readonly isShadow: boolean;
  readonly isContainer: boolean;
}
function build({ holder, isPopover, isShadow, isContainer }: Built): void {
  const host = document.createElement("div");
  host.style.cssText = `all: initial; position: fixed; inset: 0; display: block; pointer-events: none; ${isContainer ? "container: screen / size;" : ""}`;
  const root = isShadow ? host.attachShadow({ mode: "closed" }) : host;
  const box = document.createElement("div");
  box.style.cssText =
    "position: absolute; right: 12px; bottom: 12px; width: 300px; pointer-events: auto; background: white";
  const field = document.createElement("textarea");
  box.append(field);
  for (let at = 1; at <= 8; at += 1) {
    const key = document.createElement("button");
    key.textContent = `K${at}`;
    box.append(key);
  }
  root.append(box);
  if (isPopover) {
    host.popover = "manual";
  }
  (holder === "body" ? document.body : document.documentElement).append(host);
  if (isPopover) {
    host.showPopover();
  }
  Reflect.set(globalThis, "builtRoot", isShadow ? root : document);
}
const ways: readonly Built[] = [
  { holder: "body", isPopover: false, isShadow: false, isContainer: false },
  { holder: "body", isPopover: false, isShadow: true, isContainer: false },
  { holder: "body", isPopover: true, isShadow: false, isContainer: false },
  { holder: "body", isPopover: true, isShadow: true, isContainer: false },
  { holder: "html", isPopover: false, isShadow: true, isContainer: false },
  { holder: "html", isPopover: true, isShadow: true, isContainer: false },
  { holder: "html", isPopover: true, isShadow: true, isContainer: true },
  { holder: "body", isPopover: false, isShadow: true, isContainer: true },
  { holder: "body", isPopover: true, isShadow: true, isContainer: true },
];
const scrolled = (page: Page): Promise<number> => page.evaluate(() => Math.round(scrollY));
const active = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const root = Reflect.get(globalThis, "builtRoot") as ShadowRoot | Document;
    const one = root.activeElement;
    return one?.textContent?.slice(0, 6) || one?.localName || "none";
  });
async function phoneIn(kind: Kind, cleanUp: AsyncDisposableStack): Promise<BrowserContext> {
  const browser =
    (await newProfile(kind, cleanUp)).browser() ?? assert.fail("There is no browser.");
  const profile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    deviceScaleFactor: 2,
    ...(kind !== "firefox" && { isMobile: true }),
  });
  cleanUp.defer(() => profile.close());
  if (kind !== "chromium") {
    await noteRoots(profile);
  }
  return profile;
}
for (const kind of kinds) {
  test(`${kind}: a field without the tool`, { timeout: 300_000 }, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const site = await serveHosted(cleanUp, "");
    const moved: string[] = [];
    const page = await (await newProfile(kind, cleanUp)).newPage();
    for (const way of ways) {
      const name = `${kind} ${way.holder}${way.isPopover ? " popover" : ""}${way.isShadow ? " shadow" : ""}${way.isContainer ? " container" : ""}`;
      await page.goto(`${site.url}/acceptance/plants`);
      await page.evaluate(build, way);
      await page.evaluate(() => scrollTo(0, 100));
      await page.mouse.click(1280 - 250, 800 - 50);
      const field = await page.evaluate(() => {
        const root = Reflect.get(globalThis, "builtRoot") as ShadowRoot | Document;
        const one = root.querySelector("textarea");
        one?.focus({ preventScroll: true });
        return root.activeElement === one;
      });
      const seen = [await scrolled(page)];
      for (const letter of "ab c") {
        await page.keyboard.type(letter);
        await page.waitForTimeout(150);
        seen.push(await scrolled(page));
      }
      const stops: string[] = [];
      for (let at = 0; at < 10; at += 1) {
        await page.keyboard.press("Tab");
        stops.push(await active(page));
      }
      if (new Set(seen).size > 1) {
        moved.push(name);
      }
      t.diagnostic(
        `CONTROL ${name}: field ${field}, scrolled ${seen.join(" ")}, stops ${stops.join(" ")}`,
      );
    }
    assert.deepEqual(moved, [], "The page stays where it is while a person writes.");
  });
  test(`${kind}: a field of the tool`, { timeout: 300_000 }, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const site = await serveHosted(cleanUp);
    const dev = await serveWithTool(cleanUp);
    const moved: string[] = [];
    for (const [way, url] of [
      ["hosted", `${site.url}/acceptance/plants`],
      ["dev", `${dev.url}acceptance/plants`],
    ] as const) {
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(url);
      const run = await runOn(page, `controls/${kind}-${way}`, { looks: false });
      const seen: string[] = [];
      const note = async (when: string): Promise<void> => {
        const at = await scrolled(page);
        seen.push(`${when} ${at}`);
        if (at !== 0) {
          moved.push(`${way} ${when}`);
        }
      };
      if (way === "hosted") {
        await run.press("Feedback");
        await page.waitForTimeout(1200);
      }
      await note("start");
      await marked(run, "#new");
      await note("marked");
      for (const letter of "ab c") {
        await page.keyboard.type(letter);
        await page.waitForTimeout(250);
        await note(letter === " " ? "space" : letter);
      }
      await run.shot("typed");
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(300);
      await note("back");
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(250);
      await note("arrow");
      await page.evaluate(() => scrollTo(0, 0));
      await page.keyboard.type("d");
      await page.waitForTimeout(250);
      await note("d");
      t.diagnostic(`TOOL ${kind} ${way}: ${seen.join(", ")}`);
      await run.press("Add");
      await page.evaluate(() => scrollTo(0, 0));
      for (const key of ["Tab", "Shift+Tab"]) {
        await page.mouse.click(4, 400);
        const stops: string[] = [];
        for (let at = 0; at < 30; at += 1) {
          await page.keyboard.press(key);
          stops.push((await run.person.focused()).replaceAll("\n", " ").slice(0, 24) || "page");
        }
        t.diagnostic(`STOPS ${kind} ${way} ${key}: ${stops.join(" > ")}`);
      }
    }
    assert.deepEqual(moved, [], "The page stays where it is while a person writes.");
  });
  test(`${kind}: folded on a phone or not`, { timeout: 300_000 }, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const dev = await serveWithTool(cleanUp);
    const profile = await phoneIn(kind, cleanUp);
    const open: string[] = [];
    for (const path of ["acceptance/plants", "acceptance/width-first"]) {
      for (let at = 1; at <= 5; at += 1) {
        const page = await profile.newPage();
        await page.goto(`${dev.url}${path}`);
        await page.waitForTimeout(900);
        const run = await runOn(page, `controls/${kind}-fold`, { isTouch: true, looks: false });
        const isFolded = await run.person.look(
          (root) => root.querySelector("[data-folded]") !== null,
        );
        t.diagnostic(`FOLDED ${kind} ${path} ${at}: ${isFolded}`);
        if (!isFolded) {
          open.push(path);
        }
        await run.shot(path);
        await page.close();
      }
    }
    assert.deepEqual(open, [], "It is folded on a phone at first.");
  });
}

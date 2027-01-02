import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import type { FeedbackSettings } from "../core/generated/feedback-settings.ts";
import { asked, attribute } from "./fixtures/asked.ts";
import { faultsIn } from "./fixtures/faults.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { pressInSettings } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };

interface Worn {
  readonly colorScheme: string;
  readonly key: string;
  readonly font: string;
  readonly size: number;
  readonly isOwn: boolean;
  readonly isOnTheLeft: boolean;
}
const wornBy = (person: Person): Promise<Worn> =>
  person.look((root) => {
    const { colorScheme } = getComputedStyle(root.host);
    const { fontFamily, fontSize } = getComputedStyle(root.querySelector(".title") ?? root.host);
    return {
      colorScheme,
      key: getComputedStyle(root.host).getPropertyValue("--go").trim(),
      font: fontFamily,
      size: Number.parseFloat(fontSize),
      isOwn: fontFamily.startsWith('"Screen Words"'),
      isOnTheLeft:
        (root.querySelector(".desk")?.getBoundingClientRect().left ?? 0) < innerWidth / 2,
    };
  });
const wornAtLast = (person: Person, wanted: Partial<Worn>): Promise<Partial<Worn>> =>
  valueAtLast(async () => {
    const worn = await wornBy(person);
    return Object.fromEntries(
      Object.keys(wanted).map((name) => [name, worn[name as keyof Worn]]),
    ) as Partial<Worn>;
  }, wanted);
const writeStyle = (page: Page, style: string): Promise<void> =>
  page.evaluate((text) => {
    const sheet = document.querySelector("#test") ?? document.createElement("style");
    sheet.id = "test";
    sheet.textContent = text;
    document.head.append(sheet);
  }, style);
function wish(personFile: string, settings: FeedbackSettings): void {
  mkdirSync(dirname(personFile), { recursive: true });
  writeFileSync(personFile, JSON.stringify(settings));
}

const [isLight, isDark] = [{ colorScheme: "light" }, { colorScheme: "dark" }];
const night = "body { background: #101418; color: #e8eaf0; font-family: Verdana, sans-serif }";
const withKey = "#save { background: #ffd400; color: #221100; border: 0 }";

test("the tool follows the page, whatever way the page takes to change", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  const pageFont = 'Verdana, sans-serif, "Screen Words", sans-serif';
  const ownFont = '"Screen Words", sans-serif';
  const ground = "h1 { position: fixed; inset: 0; margin: 0; background: #1e1b2e; color: #eee }";
  const declared = ":root { --feedback-accent: #780078 }";
  const byClass = `.night { ${night} } .night body { background: #101418 }`;
  const steps: readonly (readonly [string, () => unknown, Partial<Worn>])[] = [
    [
      "a style comes",
      () => writeStyle(page, night + withKey),
      { ...isDark, key: "#ffd400", font: ownFont },
    ],
    ["the style goes", () => writeStyle(page, withKey), isLight],
    ["something dark covers it", () => writeStyle(page, ground), isDark],
    [
      "it names its accent",
      () => writeStyle(page, withKey + declared),
      { ...isLight, key: "#780078" },
    ],
    ["it has a dark class", () => writeStyle(page, byClass), isLight],
    [
      "the class is set",
      () => page.evaluate(() => document.documentElement.classList.add("night")),
      isDark,
    ],
    ["light is wanted", () => wish(personFile, { colorScheme: "light" }), isLight],
    [
      "its letters are wanted, and not its light",
      () => wish(personFile, { font: "page", colorScheme: "opposite" }),
      { ...isLight, font: pageFont },
    ],
    ["nothing is wanted any more", () => wish(personFile, {}), { ...isDark, font: ownFont }],
    [
      "it reads from the right",
      () => page.evaluate(() => document.documentElement.setAttribute("dir", "rtl")),
      { isOnTheLeft: true },
    ],
  ];
  for (const [what, change, wanted] of steps) {
    await change();
    assert.deepEqual(await wornAtLast(person, wanted), wanted, what);
  }
});

test("an app that draws itself late, and turns dark later, is followed", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  const steps = [
    ["", isLight],
    ["position: fixed; inset: 0; background: #101418; color: #eee", isDark],
    ["position: fixed; inset: 0", isLight],
    ["position: fixed; inset: 0; background: #101418; color: #eee", isDark],
  ] as const;
  for (const [style, wanted] of steps) {
    await setTimeout(300);
    await page.evaluate((text) => {
      const app = document.querySelector("main") ?? document.createElement("main");
      app.style.cssText = text;
      if (!app.isConnected) {
        document.body.append(app);
      }
    }, style);
    assert.deepEqual(await wornAtLast(person, wanted), wanted, style);
  }
});

test("A trial of the page changed the color of the tool.", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await asked(cleanUp, "choose");
  await page.evaluate(() => {
    const key = document.createElement("button");
    key.id = "save";
    key.textContent = "Save";
    key.style.cssText = "width: 200px; height: 40px; transition: background 0.2s";
    document.body.append(key);
  });
  const ofPage = ".red #save { background: #c00000; color: #fff }";
  const ofTrial = "html[data-control-layout='cards'] #save { background: none }";
  await writeStyle(page, withKey + ofPage + ofTrial);
  const key = async (): Promise<string> => (await wornBy(person)).key;
  await valueAtLast(key, "#ffd400");
  await person.press("Cards");
  await valueAtLast(() => attribute(page, "data-control-layout"), "cards");
  await setTimeout(800);
  assert.equal(await key(), "#ffd400");
  await page.evaluate(() => document.documentElement.classList.add("red"));
  await valueAtLast(key, "#c00000");
  assert.equal(await attribute(page, "data-control-layout"), "cards", "the trial goes on");
});

test("a dark picture that fills a light page leaves the tool light", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  for (const style of ["", "body { background: #f4f4f1 }", ":root { color-scheme: light }"]) {
    await writeStyle(page, style);
    for (const width of [0, 100]) {
      await page.evaluate((share) => {
        const picture = document.querySelector("img") ?? document.createElement("img");
        picture.src = URL.createObjectURL(
          new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>'], {
            type: "image/svg+xml",
          }),
        );
        picture.style.cssText = `position: fixed; inset: 0; height: 100%; width: ${share}%; background: #101418`;
        document.body.append(picture);
      }, width);
      await setTimeout(500);
      assert.deepEqual(await wornAtLast(person, isLight), isLight, `${style} ${width}`);
    }
  }
});

test("a page that changes in every frame is read a few times in a second", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const person = await personAt(await open("/next"));
  const looks = await person.look(
    (root) =>
      new Promise<number>((done) => {
        const seen = new Set<string>();
        let frames = 0;
        function next(): void {
          frames += 1;
          document.body.style.background = `rgb(${4 * frames}, 0, 0)`;
          seen.add(getComputedStyle(root.host).getPropertyValue("--paint"));
          if (frames < 40) {
            requestAnimationFrame(next);
          } else {
            done(seen.size);
          }
        }
        next();
      }),
  );
  assert.ok(looks > 1 && looks < 10, String(looks));
});

test(
  "a style that a script changes tells nobody, so it is read when the person comes",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/next");
    const person = await personAt(page);
    assert.deepEqual(await wornAtLast(person, isLight), isLight);
    await page.evaluate((text) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      document.adoptedStyleSheets = [sheet];
    }, night);
    const at = await person.look((root) => {
      const { x, y } = root.querySelector(".title")?.getBoundingClientRect() ?? new DOMRect();
      return { x, y };
    });
    await page.mouse.move(at.x + 4, at.y + 4);
    assert.deepEqual(await wornAtLast(person, isDark), isDark);
  },
);

test(
  "a prototype in a frame that fills the window gives its look to the tool",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/prototype");
    const person = await personAt(page);
    await page.evaluate(() => {
      const frame = document.querySelector("iframe");
      Object.assign(frame?.style ?? {}, { position: "fixed", inset: "0", margin: "0" });
      Object.assign(frame?.style ?? {}, { width: "100%", height: "100%" });
    });
    const inner = page.frames().at(-1);
    await inner?.evaluate((text) => {
      const sheet = document.createElement("style");
      sheet.textContent = text;
      document.head.append(sheet);
    }, night + withKey);
    const wanted = { ...isDark, key: "#ffd400" };
    assert.deepEqual(await wornAtLast(person, wanted), wanted);
  },
);

const mostOfPage: FeedbackSettings = {
  accentColor: "complementary",
  pageColor: 100,
  border: 5,
  shadow: 300,
  radiusFrom: "page",
  font: "page",
};
const ends = [false, true].flatMap((isInMenu) =>
  [1280, 360].flatMap((width) =>
    [{}, mostOfPage].flatMap((look) =>
      (["light", "dark"] as const).flatMap((colorScheme) =>
        [80, 160].map((textSize) => ({ isInMenu, width, ...look, colorScheme, textSize })),
      ),
    ),
  ),
);

test("at every end of the settings all can be read and reached", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await writeStyle(page, withKey);
  await person.press("Point");
  await person.mark(60, 60);
  await person.write("A title that says which week it is");
  const { size } = await wornBy(person);
  let isMenuOpen = false;
  const helpThatIsCut = (): Promise<string[]> =>
    person.look((root) =>
      [...root.querySelectorAll(".row")].flatMap((row) => {
        row.dispatchEvent(new PointerEvent("pointermove"));
        const help = root.querySelector(".settings-help");
        return help && help.scrollHeight > help.clientHeight + 1 ? [help.textContent] : [];
      }),
    );
  for (const { width, isInMenu, ...settings } of ends) {
    await page.setViewportSize({ width, height: 760 });
    if (isInMenu !== isMenuOpen) {
      await pressInSettings(person, "Themes");
      await person.pressByKeyboard("Customize theme");
      for (const group of ["Colors", "More colors", "Text", "Space", "Edges", "Depth"]) {
        await person.pressByKeyboard(group);
      }
      isMenuOpen = isInMenu;
    }
    const { colorScheme, textSize } = settings;
    wish(personFile, settings);
    const wanted = { colorScheme, isOwn: !("font" in settings), size: (size * textSize) / 100 };
    assert.deepEqual(await wornAtLast(person, wanted), wanted);
    const scene: string = JSON.stringify({ width, isInMenu, ...settings });
    assert.deepEqual(await valueAtLast(() => person.look(faultsIn), []), [], scene);
    if (isInMenu) {
      assert.deepEqual(await helpThatIsCut(), [], scene);
    }
  }
});

test("a slider follows the hand, and the tool shows each step at once", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  const { size } = await wornBy(person);
  await pressInSettings(person, "Themes");
  await person.pressByKeyboard("Customize theme");
  const [start, end] = await person.look((root) => {
    const row = [...root.querySelectorAll(".row")].find(
      (one) => one.querySelector(".row-name")?.textContent === "Text size",
    );
    const run = row?.querySelector(".slider-run");
    run?.scrollIntoView({ block: "center" });
    const { left, right, top, height } = run?.getBoundingClientRect() ?? new DOMRect();
    const y = top + height / 2;
    return [
      { x: left, y },
      { x: right, y },
    ] as const;
  });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const [share, percent] of [
    [0, 80],
    [0.5, 120],
    [1, 160],
  ] as const) {
    await page.mouse.move(start.x + share * (end.x - start.x), start.y);
    const wanted = { size: (size * percent) / 100 };
    assert.deepEqual(await wornAtLast(person, wanted), wanted);
  }
  await page.mouse.up();
  assert.equal(JSON.parse(readFileSync(personFile, "utf8")).textSize, 160);
  await person.pressByKeyboard("Reset theme");
  assert.deepEqual(await wornAtLast(person, { size }), { size });
});

test("the editor makes room when the panel grows under it", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await page.setViewportSize({ width: 760, height: 720 });
  await writeStyle(page, "#save { position: fixed; left: 40px; top: 300px }");
  await person.press("Point");
  await person.mark(60, 315);
  await run(["settings"]);
  await pressInSettings(person, "Themes");
  await person.pressByKeyboard("Customize theme");
  await person.sees("Text size");
  assert.deepEqual(await valueAtLast(() => person.look(faultsIn), []), []);
});

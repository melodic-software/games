import assert from "node:assert/strict";
import test from "node:test";

import type { Page } from "@melodic-software/browser-fixtures";

import { inBrowser, openExample } from "#open-example.ts";

interface Opening {
  readonly larger: number;
  readonly rows: number;
  readonly at: readonly [number, number];
  readonly direction: string;
  readonly word: string;
}

function faultsOf(page: Page, openings: readonly Opening[]): Promise<string[]> {
  return page.evaluate(async (all) => {
    const { button, make, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const faults: string[] = [];
    const scroller = document.scrollingElement ?? document.body;
    for (const { larger, rows, at, direction, word } of all) {
      document.documentElement.dir = direction;
      screen.host.style.setProperty("--larger", String(larger));
      const list = Array.from({ length: rows }, (_, place) => ({
        words: `${word} ${place + 1}`,
        choose: () => undefined,
      }));
      const key = button({ words: "Place" }, () => openMenu(key, "Places", list));
      const [x, y] = at;
      const style = `position: absolute; left: ${x}%; top: ${y}%; translate: ${-x}% ${-y}%`;
      const place = make("div", { style }, key);
      screen.add(place);
      key.click();
      const menu = screen.root.querySelector(".menu") as HTMLElement;
      const box = menu.getBoundingClientRect();
      const free = Math.min(
        box.left,
        box.top,
        scroller.clientWidth - box.right,
        scroller.clientHeight - box.bottom,
      );
      const about = key.getBoundingClientRect();
      const middle = [about.x + about.width / 2, about.y + about.height / 2] as const;
      const row = (menu.firstElementChild as HTMLElement).getBoundingClientRect();
      const half = Math.min(menu.scrollHeight, row.top - box.top + 1.5 * row.height);
      const broken = [
        free < 7.99 && `${free} px to an edge`,
        !key.contains(screen.root.elementFromPoint(...middle)) && "the key is covered",
        menu.scrollWidth > menu.clientWidth && "the menu scrolls sideways",
        scroller.scrollWidth > scroller.clientWidth && "the page scrolls sideways",
        menu.clientHeight < half - 1 && `only ${menu.clientHeight} of ${half} px show`,
      ].filter(Boolean);
      if (broken.length > 0) {
        const about = `text ${larger}, ${rows} rows, key ${x}/${y}, ${direction}, ${word.length}`;
        faults.push(`${about}: ${broken.join("; ")}`);
      }
      key.click();
      place.remove();
    }
    screen.remove();
    return faults;
  }, openings);
}

const places = [
  [0, 0],
  [100, 0],
  [0, 100],
  [100, 100],
  [50, 50],
] as const;
const openings: readonly Opening[] = [1, 1.6, 2].flatMap((larger) =>
  [1, 12, 60].flatMap((rows) =>
    places.flatMap((at) =>
      ["ltr", "rtl"].flatMap((direction) =>
        ["Place", "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch"].map((word) => ({
          larger,
          rows,
          at,
          direction,
          word,
        })),
      ),
    ),
  ),
);

const tooLowForWrappedRows = 200;

test(
  "A menu stays in the window, clear of its key, and never scrolls sideways.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    const faults: string[] = [];
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [700, 400],
      [700, 700],
      [1280, 800],
      [700, tooLowForWrappedRows],
    ] as const) {
      await page.setViewportSize({ width, height });
      const rowsThatWrapFit = height > tooLowForWrappedRows;
      const tried = rowsThatWrapFit ? openings : openings.filter(({ word }) => word === "Place");
      const found = await faultsOf(page, tried);
      faults.push(...found.map((fault) => `${width} x ${height}, ${fault}`));
    }
    assert.equal(faults.length, 0, `${faults.length} faults:\n${faults.slice(0, 20).join("\n")}`);
  },
);

test("A low window hid the last rows of a context menu.", inBrowser, async (t) => {
  const page = await openExample(t);
  const size = { width: 640, height: 317 };
  await page.setViewportSize(size);
  const hidden = await page.evaluate(async ({ width, height }) => {
    const { make, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const thing = make("span", {});
    screen.add(thing);
    const rows = Array.from({ length: 7 }, (_, at) => ({
      words: `Row ${at + 1}`,
      isApart: at === 6,
      choose: () => undefined,
    }));
    const faults: string[] = [];
    for (let x = 0; x <= width; x += 40) {
      for (let y = 0; y <= height; y += 20) {
        const close = openMenu(thing, "Thing", rows, { context: { at: { x, y } } });
        const menu = screen.root.querySelector(".menu") as HTMLElement;
        const { left, right, top, bottom } = menu.getBoundingClientRect();
        const isWhole = menu.scrollHeight <= menu.clientHeight;
        const isInWindow = left >= 0 && top >= 0 && right <= width && bottom <= height;
        const isOverPoint = left < x && x < right && top < y && y < bottom;
        if (!(isWhole && isInWindow) || isOverPoint) {
          faults.push(`${x}, ${y}`);
        }
        close();
      }
    }
    return faults;
  }, size);
  assert.deepEqual(hidden, []);
});

test("Beside a name that wraps, a short note broke inside its word.", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.setViewportSize({ width: 320, height: 568 });
  const linesOfNote = await page.evaluate(async () => {
    const { button, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    screen.host.style.setProperty("--larger", "2");
    const words = "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch ".repeat(3);
    const row = { words, note: "Saved", choose: () => undefined };
    const key = button({ words: "Place" }, () => openMenu(key, "Places", [row]));
    screen.add(key);
    key.click();
    const text = document.createRange();
    text.selectNodeContents(screen.root.querySelector(".menu-note") as HTMLElement);
    return text.getClientRects().length;
  });
  assert.equal(linesOfNote, 1);
});

test("A menu over a part of the same color had no edge.", inBrowser, async (t) => {
  const page = await openExample(t);
  const shadow = await page.evaluate(async () => {
    const { button, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    screen.host.style.setProperty("--sheet-edge", "rgb(1, 2, 3)");
    const row = { words: "Place 1", choose: () => undefined };
    const key = button({ words: "Place" }, () => openMenu(key, "Places", [row]));
    screen.add(key);
    key.click();
    return getComputedStyle(screen.root.querySelector(".menu") as HTMLElement).boxShadow;
  });
  assert.match(shadow, /rgb\(1, 2, 3\) 0px 0px 0px 1px(,|$)/);
});

test("On a page without a doctype, a menu ran out of the window.", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(() => {
    document.open();
    document.write('<html style="overflow: auto"><body style="overflow: auto">');
    document.write('<div style="height: 5000px"></div>');
    document.close();
  });
  assert.equal(await page.evaluate(() => document.compatMode), "BackCompat");
  assert.deepEqual(await faultsOf(page, openings), []);
});

async function openLongMenuInAScrollingBox(t: Parameters<typeof openExample>[0]): Promise<Page> {
  const page = await openExample(t);
  await page.setViewportSize({ width: 700, height: 700 });
  await page.evaluate(async () => {
    const { button, make, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const chosen: string[] = [];
    Object.assign(globalThis, { chosen });
    const rows = Array.from({ length: 60 }, (_, at) => ({
      words: `Place ${at + 1}`,
      choose: () => chosen.push(`Place ${at + 1}`),
    }));
    const key = button({ words: "Open places" }, () => openMenu(key, "Places", rows));
    const tall = make("div", { style: "height: 900px; padding: 320px 300px" }, key);
    const style = "height: 700px; overflow: auto; pointer-events: auto";
    screen.add(make("div", { class: "box", style }, tall));
  });
  return page;
}

const chosenOn = (page: Page): Promise<string[]> =>
  page.evaluate(() => Reflect.get(globalThis, "chosen"));

test(
  "A second click, a double click and a double tap on the key choose nothing.",
  inBrowser,
  async (t) => {
    const page = await openLongMenuInAScrollingBox(t);
    const key = page.getByRole("button", { name: "Open places" });
    const menu = page.getByRole("menu");
    const box = await key.boundingBox();
    assert.ok(box);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

    await page.mouse.click(x, y);
    await menu.waitFor();
    await page.mouse.click(x, y);
    await menu.waitFor({ state: "detached" });

    await page.mouse.dblclick(x, y);
    await menu.waitFor({ state: "detached" });

    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (let tap = 0; tap < 2; tap += 1) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await menu.waitFor({ state: "detached" });

    assert.deepEqual(await chosenOn(page), []);
  },
);

test("A menu closes when its key moves or the window changes size.", inBrowser, async (t) => {
  const page = await openLongMenuInAScrollingBox(t);
  const key = page.getByRole("button", { name: "Open places" });
  const menu = page.getByRole("menu");
  const focused = (): Promise<string | null | undefined> =>
    page.evaluate(
      () => document.querySelector('[data-screen="test"]')?.shadowRoot?.activeElement?.textContent,
    );

  await key.click();
  await menu.evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await menu.hover();
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(100);
  assert.equal(await menu.count(), 1, "open while its own list scrolls, also past the end");

  await page.locator(".box").evaluate((node) => node.scrollBy(0, 100));
  await menu.waitFor({ state: "detached" });
  assert.equal(await focused(), "Open places");

  await key.click();
  await page.evaluate(() => dispatchEvent(new Event("resize")));
  assert.equal(await menu.count(), 1, "open after a resize that changes nothing");
  await page.setViewportSize({ width: 600, height: 700 });
  await menu.waitFor({ state: "detached" });
  assert.equal(await key.getAttribute("aria-expanded"), "false");
});

test(
  "A menu closed at the first scroll, because its key had come up again.",
  inBrowser,
  async (t) => {
    const page = await openLongMenuInAScrollingBox(t);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const key = page.getByRole("button", { name: "Open places" });
    const menu = page.getByRole("menu");
    const topAtRest = (): Promise<number> =>
      key.evaluate(async (node) => {
        await Promise.all(node.getAnimations().map(({ finished }) => finished));
        return node.getBoundingClientRect().y;
      });
    await key.hover();
    const top = await topAtRest();
    await page.mouse.down();
    assert.notEqual(await topAtRest(), top, "the key goes down");
    await page.mouse.up();
    await menu.waitFor();
    assert.equal(await topAtRest(), top, "the key is up again");
    await menu.hover();
    await menu.evaluate((node) => {
      const tell = (): void => node.setAttribute("data-scrolled", "");
      node.addEventListener("scroll", () => requestAnimationFrame(tell), { once: true });
    });
    await page.mouse.wheel(0, 200);
    await menu.and(page.locator("[data-scrolled]")).waitFor();
  },
);

test("The keyboard walks a long menu, and sees the row it is on.", inBrowser, async (t) => {
  const page = await openLongMenuInAScrollingBox(t);
  const key = page.getByRole("button", { name: "Open places" });
  const menu = page.getByRole("menu");
  const onRow = (): Promise<readonly [string, boolean]> =>
    menu.evaluate((node) => {
      const row = (node.getRootNode() as ShadowRoot).activeElement as HTMLElement;
      const [outer, inner] = [node.getBoundingClientRect(), row.getBoundingClientRect()];
      const isSeen = inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
      return [row.textContent ?? "", isSeen] as const;
    });

  await key.press("Enter");
  assert.deepEqual(await onRow(), ["Place 1", true]);
  await page.keyboard.press("ArrowUp");
  assert.deepEqual(await onRow(), ["Place 60", true]);
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await onRow(), ["Place 1", true]);
  await page.keyboard.press("End");
  assert.deepEqual(await onRow(), ["Place 60", true]);
  await page.keyboard.press("Home");
  assert.deepEqual(await onRow(), ["Place 1", true]);
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  assert.equal(await key.evaluate((node) => node.matches(":focus")), true);
});

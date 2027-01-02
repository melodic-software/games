import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

const window = { width: 1366, height: 768 };
for (const { width, height } of [window, { width: 320, height: 568 }]) {
  const title = `At ${width} x ${height} the explanation of a row stands beside the menu, over no row.`;
  test(title, inBrowser, async (t) => {
    const page = await openExample(t, { width, height });
    await page.evaluate(async () => {
      const { button, make, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const screen = openScreen({ name: "test" });
      await screen.ready;
      const rows = ["Number", "Newest first", "Order of the agent"].map((words) => ({
        words,
        help: `${words}: in this order the comments stand below each other`,
        choose: () => undefined,
      }));
      const key = button({ words: "Sort" }, () => openMenu(key, "Sort", rows));
      const middle = "position: absolute; left: 50%; top: 50%; translate: -50% -50%";
      screen.add(make("div", { style: middle }, key));
    });
    await page.getByRole("button", { name: "Sort" }).click();
    const [menu, tip] = [page.getByRole("menu"), page.locator('[data-screen="test"] .tip')];
    for (const name of ["Newest first", "Order of the agent"]) {
      await menu.getByRole("menuitem", { name, exact: true }).hover();
      await tip.getByText(`${name}:`).waitFor();
      const [list, card] = [await menu.boundingBox(), await tip.boundingBox()];
      assert.ok(list && card);
      const isApart =
        card.x >= list.x + list.width ||
        card.x + card.width <= list.x ||
        card.y >= list.y + list.height ||
        card.y + card.height <= list.y;
      assert.ok(isApart, JSON.stringify({ list, card }));
      assert.ok(card.x >= 0 && card.y >= 0);
      assert.ok(card.x + card.width <= width && card.y + card.height <= height);
    }
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
  });
}

test("A long menu began above the window, and was wider than a phone.", inBrowser, async (t) => {
  const page = await openExample(t);
  for (const [width, height] of [
    [320, 640],
    [700, 700],
  ] as const) {
    await page.setViewportSize({ width, height });
    const free = await page.evaluate(async () => {
      const { button, make, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const screen = openScreen({ name: "test" });
      await screen.ready;
      screen.host.style.setProperty("--larger", "1.6");
      const rows = Array.from({ length: 12 }, (_, at) => ({
        words: `Place ${at + 1}`,
        choose: () => undefined,
      }));
      const key = button({ words: "Place" }, () => openMenu(key, "Places", rows));
      const middle = "position: absolute; left: 50%; top: 50%; translate: -50% -50%";
      const place = make("div", { style: middle }, key);
      screen.add(place);
      key.click();
      const menu = place.getRootNode() as ShadowRoot;
      const box = (menu.querySelector(".menu") as Element).getBoundingClientRect();
      screen.remove();
      return [box.left, box.top, innerWidth - box.right, innerHeight - box.bottom];
    });
    const least = Math.min(...free);
    assert.ok(least >= 8, `${width} x ${height}: ${free.join(", ")} px to the edges`);
  }
});

test("what stands above the rows is reached and chosen as they are", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(async () => {
    const { button, make, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const choosing = (words: string) => (): void => {
      document.title = words;
    };
    const key = button({ words: "Place" }, () =>
      openMenu(key, "Places", [{ words: "Below", choose: choosing("Below") }], {
        above: (choose) =>
          make(
            "div",
            { role: "group" },
            ...["Left", "Right"].map((words) =>
              make(
                "button",
                {
                  type: "button",
                  role: "menuitemradio",
                  "aria-checked": String(words === "Right"),
                  onclick: (press: MouseEvent) => choose(press, choosing(words)),
                },
                words,
              ),
            ),
          ),
      }),
    );
    screen.add(key);
  });
  const key = page.getByRole("button", { name: "Place" });
  const focused = (): Promise<string> =>
    page.locator('[data-screen="test"] :focus').evaluate((one) => one.textContent ?? "");
  await key.focus();
  await page.keyboard.press("Enter");
  assert.equal(await focused(), "Right", "it begins at the one that is chosen");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(), "Below");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(), "Left");
  await page.keyboard.press("End");
  assert.equal(await focused(), "Below");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  assert.equal(await page.title(), "Left");
  assert.equal(await focused(), "Place");
  await key.click();
  await page.getByRole("menuitemradio", { name: "Right" }).click();
  assert.equal(await page.title(), "Right");
  await page.getByRole("menu").waitFor({ state: "detached" });
});

test("What closed a menu closed half of the next one.", inBrowser, async (t) => {
  const page = await openExample(t);
  const seen = await page.evaluate(async () => {
    const { button, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const closers: (() => void)[] = [];
    const rows = [{ words: "Newest", choose: () => undefined }];
    const key = button({ words: "Sort" }, () => {
      closers.push(openMenu(key, "Sort", rows));
    });
    screen.add(key);
    const menu = () => screen.root.querySelector(".menu");
    key.click();
    menu()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    key.click();
    closers[0]?.();
    const second = [menu() !== null, key.ariaExpanded];
    key.click();
    return [...second, menu() !== null];
  });
  assert.deepEqual(seen, [true, "true", false]);
});

test("In a closed root a menu went away before its row was chosen.", inBrowser, async (t) => {
  const page = await openExample(t);
  const row = await page.evaluate(async () => {
    const { button, make, openMenu, partStyles }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const host = make("div");
    const root = host.attachShadow({ mode: "closed" });
    root.adoptedStyleSheets = await Promise.all(
      partStyles.map(async ({ href }) => {
        const answer = await fetch(href, { headers: { accept: "text/css" } });
        return new CSSStyleSheet().replace(await answer.text());
      }),
    );
    const choose = (): void => {
      document.title = "chosen";
    };
    const key = button({ words: "Sort" }, () =>
      openMenu(key, "Sort", [{ words: "Newest", choose }]),
    );
    root.append(key);
    document.body.append(host);
    const takePresses = (takes: boolean): void =>
      host.style.setProperty("--screen-hands", takes ? "auto" : "none");
    const hasMenu = (): boolean => root.querySelector(".menu") !== null;
    Object.assign(globalThis, { key, hasMenu, takePresses });
    key.click();
    const { left, top, width, height } = (
      root.querySelector(".menu-row") as Element
    ).getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  });
  await page.mouse.click(row.x, row.y);
  assert.equal(await page.title(), "chosen");
  for (const isOnHost of [true, false]) {
    await page.evaluate(`takePresses(${isOnHost}); key.click()`);
    assert.equal(await page.evaluate("hasMenu()"), true);
    await page.mouse.click(1300, 740);
    assert.equal(await page.evaluate("hasMenu()"), false, `on the host: ${isOnHost}`);
  }
});

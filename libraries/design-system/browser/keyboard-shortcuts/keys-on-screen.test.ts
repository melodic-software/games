import assert from "node:assert/strict";
import test from "node:test";

import { heardAfter, inBrowser, openExample } from "#open-example.ts";

test("A screen that kept all keys before it listened heard none itself.", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(async () => {
    const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const [first, second] = ["first", "second"].map((name) => {
      const screen = openScreen({ name });
      screen.keepKeys(true);
      const press = (): unknown => Reflect.get(globalThis, "heard").push(name);
      screen.listen([{ keys: [name[0] ?? ""], shown: "", does: "", group: "", press }]);
      return screen;
    });
    Object.assign(globalThis, { first, second });
  });
  const give = (name: string): Promise<void> =>
    page.evaluate((one) => Reflect.get(globalThis, one).keepKeys(false), name);
  const keys = ["f", "s", "q"];
  assert.deepEqual(await heardAfter(page, ...keys), ["second"], "the last one that asked");
  await give("second");
  assert.deepEqual(await heardAfter(page, ...keys), ["first"], "the other one still keeps them");
  await give("first");
  assert.deepEqual(await heardAfter(page, ...keys), ["first", "second", "q"]);
  await page.evaluate(() => Reflect.get(globalThis, "first").keepKeys(true));
  assert.deepEqual(await heardAfter(page, ...keys), ["first"], "also when it listened before");
});

test(
  "Letters written in a part with a closed shadow tree chose something.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    await page.evaluate(() => {
      const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
      const press = (): unknown => Reflect.get(globalThis, "heard").push("screen");
      const screen = openScreen({ name: "screen" });
      screen.listen([{ keys: ["y", "Escape"], shown: "", does: "", group: "", press }]);
      const other = document.createElement("div");
      const field = document.createElement("textarea");
      other.attachShadow({ mode: "closed" }).append(field);
      document.body.append(other);
      field.focus();
      Object.assign(globalThis, { field });
    });
    assert.deepEqual(await heardAfter(page, "y", "Escape"), ["y", "Escape"]);
    const written = await page.evaluate(() => Reflect.get(globalThis, "field").value);
    assert.equal(written, "y");
    await page.evaluate(() => {
      const field: HTMLElement = Reflect.get(globalThis, "field");
      field.addEventListener("keydown", () => field.blur());
    });
    assert.ok((await heardAfter(page, "y")).includes("screen"), "the other part lets the key go");
    assert.deepEqual(await heardAfter(page, "y"), ["screen"]);
  },
);

test(
  "A closed part that says what has its focus leaves the other keys to the page.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    await page.evaluate(() => {
      const { openScreen, tellFocus }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const press = (): unknown => Reflect.get(globalThis, "heard").push("screen");
      openScreen({ name: "screen" }).listen([
        { keys: ["y", "1", "Enter"], shown: "", does: "", group: "", press },
      ]);
      const other = document.createElement("div");
      const root = other.attachShadow({ mode: "closed" });
      root.innerHTML =
        "<textarea></textarea><h2 tabindex='-1'></h2><button></button><input type='radio' />";
      tellFocus(root);
      root.addEventListener("keydown", (event) => {
        if (event instanceof KeyboardEvent && event.key === "1") {
          event.preventDefault();
        }
      });
      document.body.append(other);
      const focusInside = (selector: string) => root.querySelector<HTMLElement>(selector)?.focus();
      Object.assign(globalThis, { focusInside });
    });
    const focus = (selector: string): Promise<void> =>
      page.evaluate((wanted) => Reflect.get(globalThis, "focusInside")(wanted), selector);
    const isTaken = async (key: string): Promise<boolean> =>
      (await heardAfter(page, key)).includes("screen");
    await focus("textarea");
    assert.equal(await isTaken("y"), false, "a letter that is written");
    await focus("h2");
    assert.equal(await isTaken("y"), true);
    assert.equal(await isTaken("1"), false, "a key that the part has used");
    for (const control of ["button", "input"]) {
      await focus(control);
      assert.deepEqual([await isTaken("Enter"), await isTaken("y")], [false, true], control);
    }
  },
);

test("The key of an open menu opened it again.", inBrowser, async (t) => {
  const page = await openExample(t);
  const signals = page.getByRole("button", { name: "Signals" });
  const menu = page.getByRole("menu");
  await signals.click();
  assert.equal(await menu.count(), 1);
  await signals.click();
  assert.equal(await menu.count(), 0);
  assert.equal(await signals.getAttribute("aria-expanded"), "false");
  await signals.click();
  await page.mouse.click(700, 20);
  assert.equal(await menu.count(), 0, "a click elsewhere closes it too");
});

test("After a choice in a menu, the game under it heard no key.", inBrowser, async (t) => {
  const page = await openExample(t);
  const signals = page.getByRole("button", { name: "Signals" });
  await signals.click();
  await page.getByRole("menuitem", { name: "Two short" }).click();
  assert.deepEqual(await heardAfter(page, "w"), ["w"]);
  await signals.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByText("One long.").waitFor();
  assert.ok(await signals.evaluate((one) => one.matches(":focus")), "the keyboard goes on there");
});

test(
  "The left arrow on a radio group without a choice passed over the last.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    const chosen = await page.evaluate(async () => {
      const { radioGroup, openScreen }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const screen = openScreen({ name: "test" });
      return ["ArrowLeft", "ArrowRight"].map((key) => {
        const picked: string[] = [];
        const { node } = radioGroup({
          name: key,
          options: ["a", "b", "c"].map((value) => ({ value, words: value })),
          now: "",
          choose: (value) => picked.push(value),
        });
        screen.add(node);
        node.dispatchEvent(new KeyboardEvent("keydown", { key }));
        return picked.join();
      });
    });
    assert.deepEqual(chosen, ["c", "a"]);
  },
);

test("Behind an open sheet, another screen still took the keys.", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(async () => {
    const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const behind = openScreen({ name: "behind" });
    const press = (): unknown => Reflect.get(globalThis, "heard").push("behind");
    behind.listen([{ keys: ["v", "Escape"], shown: "", does: "", group: "", press }]);
    Object.assign(globalThis, { behind });
  });
  const sheet = page.getByRole("dialog");
  assert.deepEqual(await heardAfter(page, "v"), ["behind"]);
  await page.keyboard.press("k");
  await sheet.waitFor();
  assert.ok(!(await heardAfter(page, "v", "Escape")).includes("behind"));
  await sheet.waitFor({ state: "hidden" });
  assert.deepEqual(await heardAfter(page, "v"), ["behind"]);

  await page.keyboard.press("k");
  await sheet.waitFor();
  await page.evaluate(() => Reflect.get(globalThis, "behind").keepKeys(true));
  assert.deepEqual(await heardAfter(page, "v"), ["behind"], "a screen that keeps all keys does");
});

test("a screen may keep its keys beside the sheet of another one", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(async () => {
    const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const beside = openScreen({ name: "beside", hearsInTurn: true });
    const press = (): unknown => Reflect.get(globalThis, "heard").push("beside");
    beside.listen([{ keys: ["v"], shown: "", does: "", group: "", press }]);
    Object.assign(globalThis, { beside });
  });
  await page.keyboard.press("k");
  await page.getByRole("dialog").waitFor();
  assert.deepEqual(await heardAfter(page, "v"), ["beside"]);
  await page.evaluate(() => {
    const own = document.createElement("dialog");
    Reflect.get(globalThis, "beside").add(own);
    own.show();
  });
  assert.ok(!(await heardAfter(page, "v")).includes("beside"), "its own sheet stops them");
});

test(
  "Enter in the sheet of another part began a new line, because a screen kept all keys.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    await page.evaluate(async () => {
      const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
      const hearAs = (name: string): void =>
        addEventListener("keydown", () => Reflect.get(globalThis, "heard").push(name), true);
      const keeper = openScreen({ name: "keeper", hearsInTurn: true });
      hearAs("before");
      keeper.keepKeys(true);
      hearAs("after");
      const press = (): unknown => Reflect.get(globalThis, "heard").push("keeper");
      keeper.listen([{ keys: ["v"], shown: "", does: "", group: "", press }]);
      Object.assign(globalThis, { keeper });
    });
    assert.deepEqual(await heardAfter(page, "v"), ["before", "keeper"]);
    assert.deepEqual(await heardAfter(page, "q"), ["before"]);
    await page.evaluate(() => Reflect.get(globalThis, "keeper").keepKeys(false));
    assert.deepEqual(await heardAfter(page, "q"), ["before", "after", "q"]);
  },
);

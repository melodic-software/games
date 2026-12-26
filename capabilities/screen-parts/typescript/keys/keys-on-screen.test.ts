import assert from "node:assert/strict";
import test from "node:test";

import { heardAfter, inBrowser, openExample } from "../example/open-example.ts";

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

test("The left arrow on a lever without a choice passed over the last.", inBrowser, async (t) => {
  const page = await openExample(t);
  const chosen = await page.evaluate(async () => {
    const { lever, openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const screen = openScreen({ name: "test" });
    return ["ArrowLeft", "ArrowRight"].map((key) => {
      const picked: string[] = [];
      const { node } = lever({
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
});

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

test(
  "A page wrote its own class into the look of a key, and a typing error there went unseen.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    const classes = await page.evaluate(() => {
      const { cap, quietKey }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
      const press = (): void => undefined;
      return [
        cap({ words: "Ring" }, press),
        cap({ words: "Ring", class: "last" }, press, "small", "go"),
        quietKey({ words: "Ring" }, press),
        quietKey({ words: "Ring", class: "last" }, press),
      ].map((key) => key.className);
    });
    assert.deepEqual(classes, ["cap", "cap small go last", "quiet", "quiet last"]);
  },
);

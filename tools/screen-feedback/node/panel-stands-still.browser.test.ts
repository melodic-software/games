import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const lettersLateMilliseconds = 300;
function notePlacesOfKeys({
  names,
  late,
}: {
  readonly names: readonly string[];
  readonly late: number;
}): void {
  const there = new Promise((come) => setTimeout(come, late));
  const { load } = FontFace.prototype;
  FontFace.prototype.load = async function () {
    await there;
    return load.call(this);
  };
  const fonts = Object.getPrototypeOf(document.fonts);
  const { add } = fonts;
  fonts.add = function (face: FontFace) {
    void there.then(() => add.call(this, face));
    return this;
  };
  const placesOfKeys = Object.fromEntries(names.map((name): [string, string[]] => [name, []]));
  Object.assign(globalThis, { placesOfKeys });
  function look(root: ShadowRoot): void {
    for (const key of root.querySelectorAll("button")) {
      const all = placesOfKeys[key.ariaLabel ?? key.textContent.trim()];
      const { x, y } = key.getBoundingClientRect();
      if (all && key.checkVisibility() && all.at(-1) !== `${x} ${y}`) {
        all.push(`${x} ${y}`);
      }
    }
    requestAnimationFrame(() => look(root));
  }
  const { attachShadow } = Element.prototype;
  Element.prototype.attachShadow = function (options) {
    const root = attachShadow.call(this, options);
    if (this.matches("[data-screen-feedback]")) {
      look(root);
    }
    return root;
  };
}

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`a panel that opens in ${kind}`, () => {
    test("a panel whose letters do not load is shown all the same", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      await page.addInitScript(() => {
        FontFace.prototype.load = () => Promise.reject(new DOMException("Broken", "NetworkError"));
      });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.press("Point");
      assert.match(await person.look((root) => root.textContent ?? ""), /Offline/);
    });

    test("a screenshot is called missing only when it cannot come any more", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      await page.addInitScript(() => {
        OffscreenCanvas.prototype.convertToBlob = () => new Promise(() => undefined);
      });
      await page.goto(`${url}page`);
      const first = await personAt(page);
      await first.press("Point");
      await first.mark(500, 30);
      await first.write("Long words");
      await first.seesKey("Send all");
      const other = await page.context().newPage();
      await other.goto(page.url());
      const second = await personAt(other);
      await second.sees("Not sent");
      assert.doesNotMatch(await second.look((root) => root.textContent ?? ""), /No screenshot/);
      await page.close();
      await second.press("Send all");
      await second.sees("Sent · No screenshot: the page closed or reloaded too soon.");
    });

    test("the keys stand still from the first moment until the panel is full", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const names = ["Point", "Send all", "Settings", "Place", "Fold"];
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const first = await personAt(page);
      await first.press("Point");
      await first.mark(500, 30);
      await first.write("Long words");
      await first.seesKey("Send all");
      const other = await page.context().newPage();
      await other.addInitScript(notePlacesOfKeys, { names, late: lettersLateMilliseconds });
      await other.goto(page.url());
      const second = await personAt(other);
      await second.sees("Long words");
      await other.waitForFunction(
        () =>
          document.fonts.size > 0 && [...document.fonts].every((one) => one.status === "loaded"),
      );
      await other.waitForTimeout(500);
      const places = await other.evaluate(() => Reflect.get(globalThis, "placesOfKeys"));
      assert.deepEqual(
        names.map((name) => [name, places[name].length, places[name]]),
        names.map((name) => [name, 1, places[name]]),
      );
    });
  });
}

await import("./adapter.browser.test.ts");
await import("./conversation.browser.test.ts");
await import("./every-setting.browser.test.ts");
await import("./in-page.browser.test.ts");
await import("./no-overlap.browser.test.ts");
await import("./panel-keys.browser.test.ts");
await import("./theme.browser.test.ts");
await import("./tooltips.browser.test.ts");

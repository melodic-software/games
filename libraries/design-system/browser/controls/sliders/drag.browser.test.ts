import assert from "node:assert/strict";
import test from "node:test";

import { heardAfter, inBrowser, openExample } from "#open-example.ts";

test("After a wheel was turned, the game under it heard no key.", inBrowser, async (t) => {
  const page = await openExample(t);
  const picture = (slider: ReturnType<typeof page.getByRole>): Promise<string> =>
    slider.locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
      await new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted)));
      return canvas.toDataURL();
    });
  for (const name of ["Direction of the light", "Strength of the light"]) {
    const slider = page.getByRole("slider", { name });
    const before = await slider.getAttribute("aria-valuenow");
    const beforePicture = name === "Direction of the light" ? await picture(slider) : null;
    await slider.dragTo(slider, { targetPosition: { x: 40, y: 10 } });
    assert.notEqual(await slider.getAttribute("aria-valuenow"), before, "it was turned");
    if (beforePicture !== null) {
      assert.notEqual(
        await picture(slider),
        beforePicture,
        "its ribs are painted where it stands now",
      );
    }
    assert.deepEqual(await heardAfter(page, "w", "a"), ["w", "a"]);
  }
  const thumbwheel = page.getByRole("slider", { name: "Direction of the light" });
  await thumbwheel.focus();
  await thumbwheel.click();
  assert.ok(
    await thumbwheel.evaluate((one) => one.matches(":focus")),
    "who had the keyboard keeps it",
  );
});

test("A control in what can be dragged was never pressed.", inBrowser, async (t) => {
  const page = await openExample(t);
  const at = await page.evaluate(async () => {
    const { button, followDrag, make, openScreen }: typeof import("../../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const heard: string[] = [];
    const key = button({ words: "Open" }, () => heard.push("pressed"));
    const style = "position: absolute; inset: 0 auto auto 0; z-index: 9; padding: 20px";
    const choice = make("select", {}, make("option", {}, "Calm"));
    choice.addEventListener("mousedown", (event) => event.preventDefault());
    choice.addEventListener("click", () => heard.push("chosen"));
    const handle = make("div", { style, class: "takes-hands" }, key, choice);
    followDrag(handle, {
      take: () => heard.push("taken"),
      move: () => undefined,
      release: () => undefined,
    });
    screen.add(handle);
    Object.assign(globalThis, { heard });
    return [key, choice].map((one) => {
      const { left, top, width, height } = one.getBoundingClientRect();
      return { x: left + width / 2, y: top + height / 2 };
    });
  });
  for (const { x, y } of [...at, { x: 5, y: 5 }]) {
    await page.mouse.click(x, y);
  }
  assert.deepEqual(await page.evaluate("heard"), ["pressed", "chosen", "taken"]);
});

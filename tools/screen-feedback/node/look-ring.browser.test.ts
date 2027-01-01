import assert from "node:assert/strict";
import { test } from "node:test";

import { stageWith } from "./fixtures/stage.ts";

await import("./fixtures/ordinary-browsers.ts");

for (const width of [1280, 390]) {
  for (const way of ["keys", "mouse"] as const) {
    test(`the ring, ${width}, ${way}`, { timeout: 60_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, "<h1>Orders</h1>", width);
      await person.press("Themes");
      await person.pressByKeyboard("Save as");
      await page.keyboard.press("Enter");
      await person.press("More for My neutral");
      await person.press("Delete");
      await person.seesNoKey("More for My neutral");
      await (way === "keys" ? person.pressByKeyboard("Undo") : person.press("Undo"));
      await person.seesNoKey("Undo");
      await page.waitForTimeout(500);
      const text = (await page.screenshot()).toString("base64");
      const parts = text.match(/.{1,20000}/g) ?? [];
      assert.ok(parts.length > 0);
      for (const [at, part] of parts.entries()) {
        process.stdout.write(`PICTURE ring-${width}-${way} ${at + 1}/${parts.length} ${part}\n`);
      }
    });
  }
}

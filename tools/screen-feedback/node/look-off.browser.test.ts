import assert from "node:assert/strict";
import { test } from "node:test";

import { stageWith } from "./fixtures/stage.ts";

await import("./fixtures/ordinary-browsers.ts");

for (const scheme of ["light", "dark"] as const) {
  test(`what is off, ${scheme}`, { timeout: 60_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, "<h1>Orders</h1>", 1280);
    await person.seesKey("Themes");
    for (const name of ["point", "rectangle", "pen", "marks"]) {
      await ask({ word: "set", scope: "user", name: `controls.${name}`, value: "off" });
    }
    for (const forcedColors of ["active", "none"] as const) {
      await page.emulateMedia({ forcedColors, colorScheme: scheme });
      await page.waitForTimeout(700);
      const text = (await page.screenshot()).toString("base64");
      const parts = text.match(/.{1,20000}/g) ?? [];
      assert.ok(parts.length > 0);
      for (const [at, part] of parts.entries()) {
        const name = `off-${scheme}-${forcedColors}`;
        process.stdout.write(`PICTURE ${name} ${at + 1}/${parts.length} ${part}\n`);
      }
    }
  });
}

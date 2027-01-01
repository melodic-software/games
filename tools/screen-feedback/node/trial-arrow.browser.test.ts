import assert from "node:assert/strict";
import { test } from "node:test";

import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

for (const kind of kinds) {
  test(`arrow ${kind}`, { timeout: 120_000 }, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, ask } = await serveWithTool(cleanUp);
    const page = await (await newProfile(kind, cleanUp)).newPage();
    await page.goto(`${url}page`);
    const person = await personAt(page);
    await person.seesKey("Point");
    const { left, top, bottom } = await page.evaluate(() => {
      const table = document.createElement("table");
      table.style.cssText =
        "position: fixed; left: 100px; top: 60.4px; border-collapse: collapse; font: 16px/1.43 serif";
      for (const words of ["Above", "Here", "Below"]) {
        const cell = table.insertRow().insertCell();
        cell.textContent = words;
        cell.style.width = "200px";
      }
      document.body.append(table);
      const box = table.rows[1]?.cells[0]?.getBoundingClientRect();
      return { left: box?.left ?? 0, top: box?.top ?? 0, bottom: box?.bottom ?? 0 };
    });
    for (const [name, y] of [
      ["top", top + 0.1],
      ["bottom", bottom - 0.1],
    ] as const) {
      await person.press("Arrow");
      await person.mayMark();
      await byMouse(
        page,
        [
          { x: left + 20, y: (top + bottom) / 2 },
          { x: left + 180, y },
        ],
        nowhere,
      );
      await person.sees("Add");
      await page.waitForTimeout(500);
      const drawn = await person.look((root) => ({
        pins: [...root.querySelectorAll(".pin")].map(
          (pin) => `${pin.textContent} ${pin.className} ${pin.hasAttribute("hidden")}`,
        ),
        said: root.querySelector(".editor")?.textContent?.slice(0, 200),
      }));
      const there = await page.evaluate(
        ([x, from, to]) =>
          [-1, -0.5, 0, 0.1, 0.5, 1, 1.5].flatMap((off) =>
            [(from ?? 0) + off, (to ?? 0) - off].map(
              (at) =>
                `${at.toFixed(2)}:${document.elementFromPoint(x ?? 0, at)?.textContent?.slice(0, 5)}`,
            ),
          ),
        [left + 180, top, bottom],
      );
      await person.write("This one");
      await person.press("Send now");
      const { batches } = (await ask({ word: "listen" })) as { batches: readonly { id: string }[] };
      await ask({ word: "ack", batch: batches[0]?.id ?? "" });
      t.diagnostic(
        `MEASURED ${kind} ${name} y=${y} top=${top} bottom=${bottom} ${JSON.stringify({ drawn, there, batches }).slice(0, 5000)}`,
      );
      assert.ok(drawn.said);
    }
  });
}

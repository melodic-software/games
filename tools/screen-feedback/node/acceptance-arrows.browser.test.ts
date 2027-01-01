import assert from "node:assert/strict";
import { test } from "node:test";

import { agentWith, runOn } from "./fixtures/acceptance.ts";
import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

interface End {
  readonly selector: string;
  readonly across: number;
  readonly down: number;
}
const cell = (row: number, column: number, across = 0.3, down = 0.5): End => ({
  selector: `#bed-${row} td:nth-child(${column})`,
  across,
  down,
});
const ways: Readonly<Record<string, readonly [End, End]>> = {
  "down to the next row": [cell(5, 1), cell(6, 1, 0.8)],
  "up to the row before": [cell(5, 1), cell(4, 1, 0.8)],
  "from the row before": [cell(4, 1), cell(5, 1, 0.8)],
  "inside one cell": [cell(5, 1, 0.1), cell(5, 1, 0.9)],
  "inside one cell, downwards": [cell(5, 1, 0.1, 0.2), cell(5, 1, 0.9, 0.8)],
  "to another cell of the row": [cell(5, 1), cell(5, 2)],
  "two rows down": [cell(4, 1), cell(6, 2)],
  "to the lower edge of a cell": [cell(5, 1, 0.1), cell(5, 1, 0.9, 0.995)],
  "to just above the lower edge": [cell(5, 1, 0.1), cell(5, 1, 0.9, 0.93)],
  "to the upper edge of a cell": [cell(5, 1, 0.1), cell(5, 1, 0.9, 0.005)],
  "from the lower edge of a cell": [cell(5, 1, 0.1, 0.995), cell(5, 1, 0.9)],
  "inside the title": [
    { selector: "#title", across: 0.05, down: 0.5 },
    { selector: "#title", across: 0.3, down: 0.5 },
  ],
  "from the title to the key": [
    { selector: "#title", across: 0.05, down: 0.5 },
    { selector: "#new", across: 0.5, down: 0.5 },
  ],
};
for (const kind of kinds) {
  test(`${kind}: arrows`, { timeout: 500_000 }, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, ask } = await serveWithTool(cleanUp);
    const agent = agentWith(ask as never);
    const profile = await newProfile(kind, cleanUp);
    const lost: string[] = [];
    for (const [name, ends] of Object.entries(ways)) {
      const page = await profile.newPage();
      await page.goto(`${url}acceptance/plants`);
      const run = await runOn(page, `arrows/${kind}`, { looks: false });
      const points: { x: number; y: number }[] = [];
      for (const { selector, across, down } of ends) {
        const box =
          (await page.locator(selector).first().boundingBox()) ?? assert.fail("There is no cell.");
        points.push({ x: box.x + box.width * across, y: box.y + box.height * down });
      }
      const [from, to] = points;
      assert.ok(from && to);
      await run.draw("Arrow", from, to);
      await run.write(name);
      await page.waitForTimeout(900);
      const mayHide = await run.has("Hide this mark");
      await run.shot(name);
      await run.press("Send now");
      const batches = (await agent.hears()) as unknown as readonly {
        comments: readonly { about: string; target: unknown; arrowsFrom: unknown }[];
      }[];
      const told = batches.flatMap(({ comments }) => comments);
      t.diagnostic(
        `ARROW ${kind} ${name}: may hide ${mayHide}, ${JSON.stringify(told.map(({ about, target, arrowsFrom }) => ({ about, target, arrowsFrom }))).slice(0, 1600)}`,
      );
      if (!mayHide) {
        lost.push(name);
      }
      await page.close();
    }
    assert.deepEqual(lost, [], "Each arrow is seen on the page.");
  });
}

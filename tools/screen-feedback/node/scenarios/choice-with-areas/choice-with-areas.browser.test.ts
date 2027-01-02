import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Target } from "#core/generated/feedback-log.ts";
import { readRequest } from "#core/read-request.ts";
import { readSelectors } from "#core/selectors.ts";

import { inBrowser, openPageIn } from "../scenarios.ts";

const request = readRequest(
  readFileSync(join(import.meta.dirname, "fixtures", "request.json"), "utf8"),
  { tools: ["rectangle", "point"] },
);

test("a choice and two marked areas arrive in one delivery", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await openPageIn(cleanUp, import.meta.dirname);
  await ask({ word: "request", request });
  await person.press("Look B");
  await person.press("Next");
  for (const look of ["look-a", "look-b"]) {
    const { x = 0, y = 0 } = (await page.locator(`#${look}`).boundingBox()) ?? {};
    await person.press("Point at it");
    await person.mayMark();
    await page.mouse.move(x + 60, y + 50);
    await page.mouse.down();
    await page.mouse.move(x + 150, y + 110, { steps: 4 });
    await page.mouse.up();
    await person.write(`Too plain in ${look}`);
    await person.press("Add");
    await person.press("Next");
  }
  await person.press("Send 3 answers");
  await person.sees("Sent. Thank you.");
  const { batches } = await ask({ word: "listen" });
  assert.equal(batches.length, 1);
  const [{ responses, comments }] = batches;
  assert.match(JSON.stringify(responses[0].answers), /"look".*"b"/);
  assert.deepEqual(
    comments.map(({ text, target }: { text: string; target: [Target] }) => {
      const { path, shape } = readSelectors(target[0].selector);
      return [text, path, shape?.kind];
    }),
    [
      ["Too plain in look-a", "#look-a", "rectangle"],
      ["Too plain in look-b", "#look-b", "rectangle"],
    ],
  );
});

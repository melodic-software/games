import assert from "node:assert/strict";
import test from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";

const { inBrowser, openPage } = await onScreen(import.meta.dirname);

test("The hints of the keys had no frame on this page.", inBrowser, async (t) => {
  const page = await openPage(t, { width: 1280, height: 720, page: "page.css" });
  const pictures = ["a", "b"].map((id) => ({ id, shape: 1.5 }));
  const sets = [{ pictures, answer: { presses: [], ending: null }, at: 0 }];
  await page.route(/\/visits$/, (route) => route.fulfill({ json: { visit: "one", sets } }));
  await page.route(/\/pictures\//, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    }),
  );
  await page.goto(new URL("/", page.url()).href);
  await page.getByRole("button", { name: "Backspace Undo" }).waitFor();
  const unframed = await page
    .locator(".strip kbd, .key-row kbd")
    .evaluateAll((hints) =>
      hints
        .filter((hint) => !getComputedStyle(hint).boxShadow.endsWith(" 0px 0px 0px 1px inset"))
        .map((hint) => hint.textContent),
    );
  assert.deepEqual(unframed, []);
});

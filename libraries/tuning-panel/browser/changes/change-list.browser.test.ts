import assert from "node:assert/strict";
import test from "node:test";

import type { ChangeList } from "@melodic-software/tuning-panel";

import { inBrowser, openPage } from "../fixtures/open-example.ts";

const size = { width: 1366, height: 768, page: "examples/changes.html" };

test(
  "a list says what was changed, by whom, and takes one or all of it back",
  inBrowser,
  async (t) => {
    const page = await openPage(t, size);
    const line = (id: string) => page.locator(`.change[data-value=${id}]`);
    assert.match(
      (await line("windSpeed").textContent()) ?? "",
      /Wind speed9\.0 → 12\.0 m\/sa friend, /,
    );
    assert.match(
      (await line("gusts").textContent()) ?? "",
      /kite maker, /,
      "a role nobody named here",
    );

    await page.getByRole("slider", { name: "Sail softness" }).press("ArrowRight");
    assert.match((await line("billow").textContent()) ?? "", /45 → 50 %you, /);
    await page.getByRole("button", { name: "Show me what Sail softness does" }).click();
    await page.getByText("This is billow").waitFor();

    await page.getByRole("button", { name: "Take Wind speed back" }).click();
    await line("windSpeed").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Put both back" }).click();
    await page.getByText("Nothing is changed.").waitFor();
    await page.getByText("It is like that now").waitFor();
  },
);

test("a list passes warnings on, and has its styles", inBrowser, async (t) => {
  const page = await openPage(t, size);
  await page.evaluate(() => {
    const { list } = globalThis as unknown as { list: ChangeList };
    list.warn(["Gusts do nothing without wind."]);
  });
  await page.getByRole("status").getByText("Gusts do nothing without wind.").waitFor();
  const display = await page
    .locator(".change")
    .first()
    .evaluate((one) => getComputedStyle(one).display);
  assert.equal(display, "grid");
});

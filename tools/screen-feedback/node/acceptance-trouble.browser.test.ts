import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import { backToList, drivenAt, expanded, looks, marked, toThemes } from "./fixtures/acceptance.ts";

const troubleIn = (root: ShadowRoot): string =>
  [...root.querySelectorAll<HTMLElement>(".trouble")]
    .filter((one) => one.checkVisibility() && one.textContent !== "")
    .map((one) => `"${one.textContent}" ${one.scrollWidth > one.clientWidth + 1 ? "TOO WIDE" : ""}`)
    .join(" ; ") || "no line";

for (const [name, options] of Object.entries(looks)) {
  test(`settings that cannot be stored at ${name}`, { timeout: 400_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `trouble-${name}`, "/acceptance/plants", options);
    const { page, person, step, press, write, note, loop } = run;
    const says = async (when: string): Promise<void> => {
      await page.waitForTimeout(700);
      const isCollapsed = await run.has("Expand");
      note(
        `LINE ${when}: ${await person.look(troubleIn)}; ${isCollapsed ? "collapsed" : "expanded"}`,
      );
    };
    await expanded(run);
    await marked(run, "#new");
    await write("Wider");
    await press("Add");
    await page.waitForTimeout(500);
    const good = readFileSync(loop.personFile, "utf8");
    await step("broken file, collapsed", async () => {
      writeFileSync(loop.personFile, "{ broken");
      await page.waitForTimeout(600);
      await press("Collapse");
      await person.sees("Collapsed on this page only.");
      await says("broken, collapsed");
    });
    await step("broken file, expanded", async () => {
      await press("Expand");
      await person.sees("Expanded on this page only.");
      await says("broken, expanded");
    });
    await step("broken file, written while the line is there", async () => {
      await marked(run, "#title");
      await write("Shorter");
      await press("Add");
      await says("broken, after a comment");
    });
    await step("broken file, loaded again", async () => {
      await press("Collapse");
      await page.waitForTimeout(500);
      await page.reload();
      await page.waitForTimeout(1500);
      await says("broken, collapsed and loaded again");
    });
    await step("repaired", async () => {
      await expanded(run);
      writeFileSync(loop.personFile, good);
      await page.waitForTimeout(600);
      await press("Collapse");
      await says("repaired, collapsed");
      await press("Expand");
      await says("repaired, expanded");
    });
    const folder = dirname(loop.personFile);
    cleanUp.defer(() => chmodSync(folder, 0o755));
    await step("locked folder, marks", async () => {
      chmodSync(folder, 0o555);
      await press("Show marks");
      await person.sees("Not saved. Try again.");
      await says("locked, marks");
    });
    await step("locked folder, collapsed", async () => {
      await press("Collapse");
      await says("locked, collapsed");
    });
    await step("locked folder, a setting", async () => {
      await expanded(run);
      await press("Settings");
      await press("Stays");
      await says("locked, a setting");
    });
    await step("locked folder, a theme", async () => {
      await backToList(run);
      await toThemes(run);
      await press("Use the theme Dark green");
      await says("locked, a theme");
    });
    await step("open again", async () => {
      await backToList(run);
      chmodSync(folder, 0o755);
      await press("Show marks");
      await says("open again, marks");
    });
    assert.deepEqual(run.failed(), []);
  });
}

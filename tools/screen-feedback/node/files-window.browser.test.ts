import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const seen = (person: Person) =>
  person.look((root) => {
    const [panel, files] = [".desk", ".files-window"].map((one) => root.querySelector(one));
    return {
      isShown: files?.checkVisibility(),
      isInside: files ? panel?.contains(files) : undefined,
      seesList: root.querySelector(".thread-list")?.checkVisibility(),
    };
  });

test("all files stand beside the comments, and can leave the panel", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  const list = join(folder, "measures.csv");
  writeFileSync(list, "a,b");
  await person.press("Whole page");
  const chooser = page.waitForEvent("filechooser");
  await person.press("Add files");
  await (await chooser).setFiles(list);
  await person.sees("measures.csv");
  await person.write("See this");
  await person.seesNoLonger("Saving file");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  assert.deepEqual(await seen(person), { isShown: false, isInside: true, seesList: true });

  await person.press("Files");
  await person.sees("measures.csv");
  assert.deepEqual(await seen(person), { isShown: true, isInside: true, seesList: false });
  await person.press("Pictures");
  await person.sees("No files here");
  await person.press("Others");
  await person.sees("measures.csv");

  await person.press("Files in a window of its own");
  await person.seesKey("In the panel");
  assert.equal(await person.focused(), "In the panel", "the same key takes it back");
  const both = { isShown: true, isInside: false, seesList: true };
  assert.deepEqual(await valueAtLast(() => seen(person), both), both);
  await page.reload();
  const again = await personAt(page);
  await again.sees("measures.csv");
  assert.deepEqual(await seen(again), both, "it stands there after a reload");
  await again.press("Open comment 1");
  await again.sees("Send now");
  assert.equal(await again.words("Comment"), "See this");
  await page.keyboard.press("Escape");
  await again.press("In the panel");
  const inside = { isShown: false, isInside: true, seesList: true };
  assert.deepEqual(await valueAtLast(() => seen(again), inside), inside);
});

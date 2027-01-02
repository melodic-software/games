import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { suite, test } from "node:test";

import { unzipSync } from "fflate";

import { hasBody } from "../core/annotation.ts";
import { textOf } from "../core/text.ts";
import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { comment, inBrowser } from "./fixtures/stage.ts";
import { filesOfLog, readLog } from "./log-file.ts";

async function openWithOneDraft(cleanUp: AsyncDisposableStack) {
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  await comment(page, person, "#save");
  await person.press("Send all");
  await person.seesAllSent();
  const list = join(loop.folder, "a list.txt");
  writeFileSync(list, "one, two");
  await person.press("Whole page");
  const chooser = page.waitForEvent("filechooser");
  await person.press("Add files");
  await (await chooser).setFiles(list);
  await person.write("Wider");
  await person.seesNoLonger("Saving file");
  await page.keyboard.press("Enter");
  await person.sees("Draft");
  await person.press("Settings");
  return { loop, page, person };
}

suite("a copy of all comments", () => {
  test("is one file that the tool reads in, with the drafts", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openWithOneDraft(cleanUp);
    const download = page.waitForEvent("download");
    await person.press("Export");
    const saved = await download;
    assert.match(saved.suggestedFilename(), /^feedback-\d{4}-\d\d-\d\d\.zip$/);
    const zip = join(loop.folder, "copy.zip");
    await saved.saveAs(zip);
    const folder = join(loop.folder, "copy");
    for (const [name, content] of Object.entries(unzipSync(readFileSync(zip)))) {
      const path = join(folder, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
    const events = readLog(folder);
    const items = events.flatMap((event) => (event.type === "sent" ? event.batch.first.items : []));
    assert.deepEqual(items.filter(hasBody).map(textOf), ["Here", "Wider"]);
    const list = filesOfLog(folder, events).find(({ name }) => name === "a list.txt");
    assert.equal(readFileSync(list?.path ?? "", "utf8"), "one, two");
    const { draftCount } = await loop.ask({ word: "comments" });
    assert.equal(draftCount, 1, "the comment itself still waits");
    await loop.ask({ word: "import", from: folder });
    const { comments } = await loop.ask({ word: "comments" });
    assert.deepEqual(
      comments.map(({ text }: { text: string }) => text),
      ["Here", "Wider"],
    );
  });

  test("is also there as text", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openWithOneDraft(cleanUp);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await person.press("Copy as text");
    await person.sees("Copied");
    const [address, ...lines] = (await page.evaluate(() => navigator.clipboard.readText())).split(
      "\n",
    );
    assert.equal(address, page.url());
    assert.deepEqual(lines, [
      "1. Save: Here (Sent)",
      "   Place: a point in #save; 50 % from the left, 50 % from the top",
      "2. The whole page: Wider (Draft)",
      "   Files: a list.txt",
    ]);
  });
});

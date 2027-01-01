import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, mkdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { test } from "node:test";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { openLoop, openWholeLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";

const largeBytes = 25 * 1024 * 1024;
const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };

async function drop(
  page: Page,
  person: Person,
  selector: string,
  ...files: readonly string[]
): Promise<void> {
  const at = await person.look(
    new Function(
      "root",
      `const { x, y, width, height } = root.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };`,
    ) as (root: ShadowRoot) => { x: number; y: number },
  );
  const driver = await page.context().newCDPSession(page);
  const dragged = { items: [], files: [...files], dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const) {
    await driver.send("Input.dispatchDragEvent", { type, ...at, data: dragged });
  }
}
const field = ".editor .writing-field";

test(
  "files come along by drop, paste and the key, and nothing is downloaded",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask, folder, browser } = await openLoop(cleanUp);
    const page = await open("/page");
    let downloads = 0;
    page.on("download", () => {
      downloads += 1;
    });
    const person = await personAt(page);
    const largest = join(folder, "largest.bin");
    writeFileSync(largest, randomBytes(largeBytes));
    await person.press("Point");
    await person.mark(60, 60);
    await drop(page, person, field, largest);
    await person.sees("largest.bin");
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    const [sent] = (await ask({ word: "listen" })).batches[0].comments;
    assert.deepEqual([sent.text, sent.files.length, sent.files[0].name], ["", 1, "largest.bin"]);
    assert.ok(
      readFileSync(sent.files[0].path).equals(readFileSync(largest)),
      "every byte is there",
    );

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(30, 20);
      canvas.getContext("2d")?.fillRect(0, 0, 30, 20);
      const picture = await canvas.convertToBlob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
    });
    await person.press("1");
    await person.press("Reply");
    await person.write("Like this");
    await page.keyboard.press("Control+V");
    await person.sees("image.png");
    await person.seesNoLonger("Saving file");
    await page.keyboard.press("Control+Enter");
    await person.seesAllSent();
    const { messages: said } = (await ask({ word: "comments", comment: "c1" })).comment;
    const [pasted] = said.at(-1).files;
    const { width, height } = await seePicture(browser, pasted.path);
    assert.deepEqual(
      [said.at(-1).text, pasted.format, width, height],
      ["Like this", "image/png", 30, 20],
    );

    const list = join(folder, "a list.txt");
    const notInUtf8 = Buffer.from("Größe\nTwo", "latin1");
    writeFileSync(list, notInUtf8);
    const chooser = page.waitForEvent("filechooser");
    await person.press("Whole page");
    await person.press("Add files");
    await (await chooser).setFiles(list);
    await person.sees("a list.txt");
    await person.press("Send all");
    await person.seesAllSent();
    const [note] = (await ask({ word: "comments", comment: "c2" })).comment.files;
    assert.ok(readFileSync(note.path).equals(notInUtf8));
    assert.match(note.path, /a list\.txt$/);
    assert.equal(downloads, 0);
  },
);

test("neither words nor files are lost when the program or the page ends", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, folder, kill } = await openWholeLoop(cleanUp);
  const page = await open("/page");
  const first = await personAt(page);
  const [plan, data] = [join(folder, "plan.txt"), join(folder, "data.csv")];
  writeFileSync(plan, "The plan");
  writeFileSync(data, "a,b");
  await first.press("Point");
  await first.mark(60, 60);
  await drop(page, first, field, plan);
  await first.sees("plan.txt");
  await kill();
  await drop(page, first, field, data);
  await first.write("See both");
  await first.sees("data.csv");
  await open("/page");
  await (await personAt(page)).sees("data.csv");
  await (await personAt(page)).seesNoLonger("Saving file");
  await page.reload();
  const person = await personAt(page);
  await person.sees("data.csv");
  assert.equal(await person.words("Comment"), "See both");
  await person.press("Send now");
  await person.sees("Sent");
  const { files } = (await ask({ word: "comments", comment: "c1" })).comment;
  const contents = files.map(({ path }: { path: string }) => readFileSync(path, "utf8"));
  assert.deepEqual(contents, ["The plan", "a,b"]);
});

test("the keys stay under the pointer while a file is kept", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const large = join(folder, "all-the-measurements-of-this-year.bin");
  writeFileSync(large, randomBytes(largeBytes));
  const heightOfEditor = (): Promise<number | undefined> =>
    person.look((root) => root.querySelector(".editor")?.getBoundingClientRect().height);
  await person.press("Point");
  await person.mark(60, 60);
  await drop(page, person, field, large);
  await person.sees("Saving file");
  const height = await heightOfEditor();
  await person.seesNoLonger("Saving file");
  assert.equal(await heightOfEditor(), height);
});

test("a comment that is opened again too early keeps its file", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const large = join(folder, "large.bin");
  writeFileSync(large, randomBytes(largeBytes));
  await person.press("Point");
  await person.mark(60, 60);
  await person.write("One");
  await person.seesKey("Send all");
  await drop(page, person, field, large);
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Add");
  await person.press("1");
  await person.write(" two");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  const { text, files } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.deepEqual([text, files?.length], ["One two", 1]);
});

test(
  "a file that misses the field begins a comment, or joins the open one",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoop(cleanUp);
    const page = await open("/page");
    const person = await personAt(page);
    const mayOpen = await person.look((root) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["<h1>Missed</h1>"], "missed.html"));
      return ["dragover", "drop"].map((type) =>
        root
          .querySelector(".title")
          ?.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer })),
      );
    });
    assert.deepEqual(mayOpen, [false, false], "the browser does not open it");
    await person.sees("The whole page");
    await person.sees("missed.html");
    const isTaken = await person.look((root) => {
      const pasted = new DataTransfer();
      pasted.items.add(new File(["a,b"], "pasted.csv"));
      const options = { bubbles: true, cancelable: true, clipboardData: pasted };
      return root.querySelector(".title")?.dispatchEvent(new ClipboardEvent("paste", options));
    });
    assert.equal(isTaken, false);
    await person.sees("pasted.csv");
    await person.press("Send now");
    const [{ files }] = (await ask({ word: "listen" })).batches[0].comments;
    assert.deepEqual(
      files.map(({ name }: { readonly name: string }) => name),
      ["missed.html", "pasted.csv"],
    );
  },
);

test("a folder cannot come along, and the person is told", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  mkdirSync(join(folder, "drafts"));
  await person.press("Point");
  await person.mark(60, 60);
  await person.write("All of these");
  await drop(page, person, field, join(folder, "drafts"));
  await person.sees("Not saved: drafts. Add it again if you need it.");
  await person.press("Send now");
  await person.sees("Sent · Not saved: drafts");
  const { text, files, missingFiles } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.deepEqual([text, files, missingFiles], ["All of these", undefined, ["drafts"]]);

  mkdirSync(join(folder, "photos"));
  await person.press("1");
  await person.press("Reply");
  await person.write("And these");
  await drop(page, person, field, join(folder, "photos"));
  await person.sees("Not saved: photos. Add it again if you need it.");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent · Not saved: drafts, photos");
  await person.seesNoLonger("Add it again");
  await person.press("1");
  await person.sees("And these");
  await person.sees("Not saved: photos");
});

test("another window does not give a file up while it is still coming", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, folder, site } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.evaluate((url) => void window.open(url), `${site}/page`),
  ]);
  await popup.waitForSelector("[data-screen-feedback]");
  const other = await personAt(popup);
  await page.bringToFront();
  const large = join(folder, "large.bin");
  writeFileSync(large, randomBytes(largeBytes));
  await person.press("Whole page");
  await person.write("See the file");
  await drop(page, person, field, large);
  await person.sees("Saving file");
  await page.close();
  await other.sees("Not saved yet: large.bin");
  await other.press("Send all");
  await other.sees("Sent · Not saved: large.bin");
  const { missingFiles } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.deepEqual(missingFiles, ["large.bin"]);
});

test("a file that was lost with a reload is named until it is sent", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const large = join(folder, "large.bin");
  writeFileSync(large, randomBytes(largeBytes));
  await person.press("Point");
  await person.mark(60, 60);
  await person.write("See the file");
  await drop(page, person, field, large);
  await person.sees("Saving file");
  await page.reload();
  const again = await personAt(page);
  await again.sees("Not saved: large.bin. Add it again if you need it.");
  assert.equal(await again.words("Comment"), "See the file");
  await again.press("Send now");
  await again.sees("Sent · Not saved: large.bin");
  const { missingFiles } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.deepEqual(missingFiles, ["large.bin"]);
});

const hashOf = async (path: string): Promise<string> => {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
};
test("neither the size nor the number of files has a limit", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const film = join(folder, "film.bin");
  writeFileSync(film, randomBytes(1_000_000));
  truncateSync(film, 300_000_000);
  const notes = Array.from({ length: 24 }, (_, at) => join(folder, `note-${at}.txt`));
  for (const note of notes) {
    writeFileSync(note, note);
  }
  await person.press("Point");
  await person.mark(60, 60);
  await drop(page, person, field, film, ...notes);
  await person.sees("note-23.txt");
  await person.seesNoLonger("Saving file");
  await person.press("Send now");
  await person.sees("Sent");
  const { files } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.equal(files.length, 25);
  assert.equal(await hashOf(files[0].path), await hashOf(film));
});

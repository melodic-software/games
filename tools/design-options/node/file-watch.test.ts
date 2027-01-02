import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, type TestContext, test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { watchFiles } from "./file-watch.ts";

const home = mkdtempSync(join(tmpdir(), "file-watch-"));
after(() => rmSync(home, { recursive: true, force: true }));
const aside = join(home, "aside");

async function watchTwo(t: TestContext) {
  const folder = mkdtempSync(join(home, "pictures-"));
  const files = ["one.png", "other.png"].map((name) => join(folder, name)) as [string, string];
  for (const file of files) {
    writeFileSync(file, "1");
  }
  let count = 0;
  const stop = watchFiles(files, () => {
    count += 1;
  });
  t.after(stop);
  const isTold = async (times: number, what: string): Promise<void> => {
    const end = Date.now() + 3000;
    while (count < times && Date.now() < end) {
      await setTimeout(20);
    }
    assert.equal(count, times, what);
  };
  await isTold(1, "how it stands at the beginning");
  return { folder, files, stop, isTold };
}

test("Nobody heard that a file was gone, or that it came back.", async (t) => {
  const { folder, files, isTold } = await watchTwo(t);
  renameSync(files[0], aside);
  await isTold(2, "gone");
  renameSync(aside, files[0]);
  await isTold(3, "back");
  writeFileSync(join(folder, "unrelated.txt"), "1");
  await setTimeout(700);
  await isTold(3, "nothing happened to them since");
});

test("Nobody heard that a whole folder came back.", async (t) => {
  const { folder, isTold } = await watchTwo(t);
  renameSync(folder, aside);
  await isTold(2, "gone");
  renameSync(aside, folder);
  await isTold(3, "back");
});

test("A file that was still being copied was told as if it were whole.", async (t) => {
  const { folder, files, isTold } = await watchTwo(t);
  rmSync(folder, { recursive: true });
  await isTold(2, "gone");
  mkdirSync(folder);
  for (const file of files) {
    for (let piece = 0; piece < 6; piece += 1) {
      appendFileSync(file, "1");
      await setTimeout(80);
      await isTold(2, "not yet whole");
    }
  }
  await isTold(3, "whole");
});

test("Something was told after its end.", async (t) => {
  const { files, stop, isTold } = await watchTwo(t);
  stop();
  assert.ok(!process.getActiveResourcesInfo().includes("Timeout"), "nothing looks again");
  let isToldLate = false;
  watchFiles(files, () => {
    isToldLate = true;
  })();
  rmSync(files[0]);
  await setTimeout(700);
  await isTold(1, "only the beginning");
  assert.ok(!isToldLate, "it ended while it looked");
});

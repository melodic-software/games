import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { newFolder } from "./fixtures/ask.ts";
import { jsonFolder, Refusal } from "./index.ts";

test("what is kept under a name comes back, and the last one counts", async () => {
  const folder = join(newFolder(), "not/there/yet");
  const sets = jsonFolder(folder);
  assert.deepEqual([await sets.names(), await sets.read("Low light")], [[], undefined]);
  await sets.write("Low light", { lamp: 1 });
  await sets.write("Größe 2", { lamp: 3 });
  await sets.write("Low light", { lamp: 2 });
  writeFileSync(join(folder, "read me.txt"), "");
  assert.deepEqual(await sets.names(), ["Größe 2", "Low light"]);
  assert.deepEqual(await sets.read("Low light"), { lamp: 2 });
  assert.equal(readFileSync(join(folder, "Low light.json"), "utf8"), '{\n  "lamp": 2\n}\n');
});

test("a folder in the folder keeps its own files", async () => {
  const folder = newFolder();
  const sets = jsonFolder(folder);
  await sets.within("Kite 2").write("calm", { lamp: 1 });
  assert.deepEqual(await sets.within("Kite 2").names(), ["calm"]);
  assert.deepEqual([await sets.names(), readdirSync(folder)], [[], ["Kite 2"]]);
});

test("An empty message wiped out what was kept.", async () => {
  const sets = jsonFolder(newFolder());
  await sets.write("calm", { lamp: 1 });
  await assert.rejects(sets.write("calm", undefined), Refusal);
  assert.deepEqual(await sets.read("calm"), { lamp: 1 });
});

test("A file that could not be read was taken for one that is not there.", async () => {
  const folder = newFolder();
  mkdirSync(join(folder, "calm.json"));
  await assert.rejects(jsonFolder(folder).read("calm"), { code: "EISDIR" });
  writeFileSync(join(folder, "file"), "");
  await assert.rejects(jsonFolder(join(folder, "file")).names(), { code: "ENOTDIR" });
});

test("A name that a page had chosen led to another folder.", async () => {
  const folder = newFolder();
  const sets = jsonFolder(join(folder, "sets"));
  const names = ["a/b", "a\\b", "/etc/x", "..", ".hidden", "", " a", "a\n", "a\0", "C:a"];
  for (const name of names) {
    await assert.rejects(sets.write(name, 1), Refusal, name);
    await assert.rejects(sets.read(name), Refusal, name);
    assert.throws(() => sets.within(name), Refusal, name);
  }
  assert.deepEqual(readdirSync(folder), []);
});

test("the longest name fits in the name of a file, and a longer one is told why", async () => {
  const sets = jsonFolder(newFolder());
  const longest = "\u{20000}".repeat(60);
  await sets.write(longest, 1);
  assert.deepEqual(await sets.names(), [longest]);
  await assert.rejects(sets.write(`${longest}x`, 1), {
    message: "This name is too long. Use at most 60 characters.",
  });
});

test("A letter that is written with a mark of its own was refused.", async () => {
  const sets = jsonFolder(newFolder());
  await sets.write("हिन्दी", 1);
  await sets.write("Größe".normalize("NFD"), 2);
  assert.equal(await sets.read("Größe"), 2);
  assert.deepEqual(await sets.names(), ["Größe", "हिन्दी"]);
});

test("Two windows wrote at once and left half a file.", async () => {
  const folder = newFolder();
  const sets = jsonFolder(folder);
  const long = "x".repeat(200_000);
  await Promise.all(Array.from({ length: 20 }, (_, at) => sets.write("one", { at, long })));
  const kept = (await sets.read("one")) as { long: string };
  assert.equal(kept.long, long);
  assert.deepEqual(readdirSync(folder), ["one.json"], "nothing else is left");
});

import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { newFolder } from "./fixtures/ask.ts";
import { jsonFolder, Refusal } from "./index.ts";

test("what is kept under a name comes back, and the last one counts", async () => {
  const folder = join(newFolder(), "not/there/yet");
  const presets = jsonFolder(folder);
  assert.deepEqual([await presets.names(), await presets.read("Low light")], [[], undefined]);
  await presets.write("Low light", { lamp: 1 });
  await presets.write("Größe 2", { lamp: 3 });
  await presets.write("Low light", { lamp: 2 });
  writeFileSync(join(folder, "read me.txt"), "");
  assert.deepEqual(await presets.names(), ["Größe 2", "Low light"]);
  assert.deepEqual(await presets.read("Low light"), { lamp: 2 });
  assert.equal(readFileSync(join(folder, "Low light.json"), "utf8"), '{\n  "lamp": 2\n}\n');
});

test("a folder in the folder keeps its own files", async () => {
  const folder = newFolder();
  const presets = jsonFolder(folder);
  await presets.within("Kite 2").write("calm", { lamp: 1 });
  assert.deepEqual(await presets.within("Kite 2").names(), ["calm"]);
  assert.deepEqual([await presets.names(), readdirSync(folder)], [[], ["Kite 2"]]);
});

test("An empty message wiped out what was kept.", async () => {
  const presets = jsonFolder(newFolder());
  await presets.write("calm", { lamp: 1 });
  await assert.rejects(presets.write("calm", undefined), Refusal);
  assert.deepEqual(await presets.read("calm"), { lamp: 1 });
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
  const presets = jsonFolder(join(folder, "presets"));
  const names = ["a/b", "a\\b", "/etc/x", "..", ".hidden", "", " a", "a\n", "a\0", "C:a"];
  for (const name of names) {
    await assert.rejects(presets.write(name, 1), Refusal, name);
    await assert.rejects(presets.read(name), Refusal, name);
    assert.throws(() => presets.within(name), Refusal, name);
  }
  assert.deepEqual(readdirSync(folder), []);
});

test("the longest name fits in the name of a file, and a longer one is told why", async () => {
  const presets = jsonFolder(newFolder());
  const longest = "\u{20000}".repeat(60);
  await presets.write(longest, 1);
  assert.deepEqual(await presets.names(), [longest]);
  await assert.rejects(presets.write(`${longest}x`, 1), {
    message: "This name is too long. Use at most 60 characters.",
  });
});

test("A letter that is written with a mark of its own was refused.", async () => {
  const presets = jsonFolder(newFolder());
  await presets.write("हिन्दी", 1);
  await presets.write("Größe".normalize("NFD"), 2);
  assert.equal(await presets.read("Größe"), 2);
  assert.deepEqual(await presets.names(), ["Größe", "हिन्दी"]);
});

test("Two windows wrote at once and left half a file.", async () => {
  const folder = newFolder();
  const presets = jsonFolder(folder);
  const long = "x".repeat(200_000);
  await Promise.all(Array.from({ length: 20 }, (_, at) => presets.write("one", { at, long })));
  const kept = (await presets.read("one")) as { long: string };
  assert.equal(kept.long, long);
  assert.deepEqual(readdirSync(folder), ["one.json"], "nothing else is left");
});

import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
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

test("A name that a page had chosen led to another folder.", async () => {
  const folder = newFolder();
  const sets = jsonFolder(join(folder, "sets"));
  const names = ["a/b", "a\\b", "/etc/x", "..", ".hidden", "", " a", "a\n", "a\0", "C:a"];
  for (const name of [...names, "x".repeat(61)]) {
    await assert.rejects(sets.write(name, 1), Refusal, name);
    await assert.rejects(sets.read(name), Refusal, name);
  }
  assert.deepEqual(readdirSync(folder), []);
});

test("the longest name fits in the name of a file, in every script", async () => {
  const sets = jsonFolder(newFolder());
  const longest = "\u{20000}".repeat(60);
  await sets.write(longest, 1);
  assert.deepEqual(await sets.names(), [longest]);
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

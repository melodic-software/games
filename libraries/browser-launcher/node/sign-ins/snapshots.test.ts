import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import {
  folderOfPerson,
  forgetSnapshots,
  openFolder,
  placesIn,
  readSnapshot,
  stampOf,
  writeSnapshot,
} from "./snapshots.ts";

const scratch = mkdtempSync(join(tmpdir(), "snapshots-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
function newFolder(): string {
  const folder = join(mkdtempSync(join(scratch, "state-")), "toolbox", "sign-ins");
  openFolder(folder);
  return folder;
}
const modeOf = (path: string): number => statSync(path).mode & 0o777;
const site = "https://a.test:8443";
const textWith = (value: string): string =>
  JSON.stringify({
    cookies: [],
    origins: [{ origin: site, localStorage: [{ name: "token", value }] }],
  });

test("only the person can read what is kept, and Git leaves it out", {
  skip: process.platform === "win32",
}, () => {
  const folder = newFolder();
  writeSnapshot(folder, site, textWith("1"));
  assert.equal(modeOf(folder), 0o700);
  assert.equal(modeOf(join(folder, "https%3A%2F%2Fa.test%3A8443.json")), 0o600);
  assert.equal(readFileSync(join(folder, ".gitignore"), "utf8"), "*\n");
  assert.deepEqual(placesIn(folder), [site]);
});

test("the folder lies in the state folder of the person, whatever folder this is", () => {
  const fallback = join(".local", "state", "toolbox", "sign-ins");
  assert.ok(folderOfPerson({}).endsWith(fallback));
  assert.ok(folderOfPerson({ XDG_STATE_HOME: "here" }).endsWith(fallback));
  assert.equal(folderOfPerson({ XDG_STATE_HOME: scratch }), join(scratch, "toolbox", "sign-ins"));
});

test("only forgetting changes the stamp of the folder", () => {
  const folder = newFolder();
  const stamp = stampOf(folder);
  writeSnapshot(folder, site, textWith("1"));
  assert.equal(openFolder(folder), stamp);
  for (const host of ["other.test", undefined]) {
    const before = openFolder(folder);
    forgetSnapshots(folder, host);
    assert.equal(stampOf(folder), undefined);
    assert.notEqual(openFolder(folder), before);
  }
});

test("a damaged snapshot goes alone, and the report holds nothing of it", () => {
  const folder = newFolder();
  writeSnapshot(folder, "b.test", textWith("other"));
  for (const damaged of [
    "my-secret",
    "",
    "null",
    '{"cookies":{}}',
    textWith("my-secret").slice(9),
  ]) {
    writeSnapshot(folder, site, damaged);
    const told: string[] = [];
    assert.equal(
      readSnapshot(folder, site, (problem) => told.push(problem)),
      undefined,
    );
    assert.equal(told.length, 1);
    assert.doesNotMatch(told.join(), /my-secret/);
    assert.deepEqual(placesIn(folder), ["b.test"]);
  }
  assert.ok(readSnapshot(folder, "b.test", assert.fail));
});

test("programs that write the same site at once leave a whole snapshot, also when one is killed", async () => {
  const folder = newFolder();
  const program = `import { writeSnapshot } from ${JSON.stringify(import.meta.resolve("./snapshots.ts"))};
const [, folder, site, text, times] = process.argv;
for (let index = 0; index < Number(times); index += 1) {
  writeSnapshot(folder, site, text);
  if (index === 5) process.stdout.write("writing");
}`;
  const start = (value: string, times: string) =>
    spawn(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        program,
        folder,
        site,
        textWith(value.repeat(50_000)),
        times,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
  const killed = start("k", "Infinity");
  const others = ["a", "b", "c", "d"].map((value) => once(start(value, "100"), "close"));
  await once(killed.stdout, "data");
  let seen = 0;
  const watching = setInterval(() => {
    assert.ok(readSnapshot(folder, site, assert.fail));
    seen += 1;
  }, 1);
  killed.kill("SIGKILL");
  const codes = (await Promise.all(others)).map(([code]) => code);
  clearInterval(watching);
  assert.deepEqual(codes, [0, 0, 0, 0]);
  assert.ok(seen > 0);
  assert.ok(readSnapshot(folder, site, assert.fail));
  assert.deepEqual(placesIn(folder), [site]);
});

test("nothing is there before the first sign-in", () => {
  const folder = newFolder();
  assert.deepEqual(placesIn(folder), []);
  assert.equal(readSnapshot(folder, site, assert.fail), undefined);
});

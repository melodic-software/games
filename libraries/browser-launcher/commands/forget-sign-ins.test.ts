import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { folderOfPerson, openFolder, placesIn, writeSnapshot } from "../node/sign-ins/snapshots.ts";
import { run } from "./forget-sign-ins.ts";

const state = mkdtempSync(join(tmpdir(), "forget-"));
const before = process.env["XDG_STATE_HOME"];
process.env["XDG_STATE_HOME"] = state;
after(() => {
  if (before === undefined) {
    delete process.env["XDG_STATE_HOME"];
  } else {
    process.env["XDG_STATE_HOME"] = before;
  }
  rmSync(state, { recursive: true, force: true });
});
const repositoryAroundTheFolder = join(state, ".git");
mkdirSync(repositoryAroundTheFolder);

const folder = folderOfPerson();
const interrupted = "0b8f6c1e-6d0f-4c55-9a53-0f4a2f9a3c11";
const above = ["a.test", "https://a.test"];
const others = ["https://b.test:8443", "notwww.a.test"];

function keep(): void {
  openFolder(folder);
  const named = ["www.a.test", "https://www.a.test", "http://x.www.a.test:81"];
  for (const place of [...above, ...others, ...named]) {
    writeSnapshot(folder, place, "my-secret");
  }
  writeFileSync(join(folder, `www.a.test.json.${interrupted}`), "my-secret");
}

test("one host is forgotten with the names below it, and nothing else", () => {
  for (const site of ["www.a.test", "https://WWW.a.test/account?tab=1"]) {
    keep();
    const answer = JSON.stringify(run({ site, all: false }));
    assert.deepEqual(new Set(placesIn(folder)), new Set([...above, ...others]));
    assert.ok(!readdirSync(folder).some((name) => name.includes(interrupted)));
    assert.doesNotMatch(answer, /b\.test|my-secret/);
  }
});

test("everything is forgotten, and forgetting twice is harmless", () => {
  keep();
  run({ all: true });
  assert.ok(!existsSync(folder));
  run({ all: true });
  run({ site: "a.test", all: false });
});

test("nothing is forgotten without a clear request", () => {
  keep();
  const kept = placesIn(folder);
  for (const given of [
    { all: false },
    { all: true, site: "a.test" },
    { all: false, site: "a b" },
  ]) {
    assert.throws(() => run(given), { exitCode: 2 });
  }
  assert.deepEqual(placesIn(folder), kept);
});

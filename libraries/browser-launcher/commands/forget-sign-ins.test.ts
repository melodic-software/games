import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { asideFrom, openSignInFile, signInFilePath } from "../node/sign-ins/sign-in-file.ts";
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

const sites = ["https://a.test", "https://accounts.a.test", "https://b.test"];

function keep(): void {
  const file = openSignInFile(signInFilePath(), assert.fail);
  file.save(sites.map((site) => ({ scope: `local ${site}`, name: "token", value: "my-secret" })));
  file.close();
}

function kept(): string[] {
  const file = openSignInFile(signInFilePath(), assert.fail);
  const scopes = file.places().map(({ scope }) => scope);
  file.close();
  return scopes;
}

test("one site is forgotten, by its name or an address of it, and the answer names no other", () => {
  for (const site of ["a.test", "https://a.test/account?tab=1"]) {
    keep();
    const answer = JSON.stringify(run({ site, all: false }));
    assert.deepEqual(kept(), ["local https://b.test"]);
    assert.doesNotMatch(answer, /b\.test|accounts|my-secret/);
  }
});

test("everything is forgotten, also what was put aside", () => {
  keep();
  writeFileSync(asideFrom(signInFilePath()), "my-secret");
  run({ all: true });
  assert.deepEqual(kept(), []);
  assert.ok(!existsSync(asideFrom(signInFilePath())));
});

test("nothing is forgotten without a clear request", () => {
  keep();
  for (const given of [
    { all: false },
    { all: true, site: "a.test" },
    { all: false, site: "a b" },
  ]) {
    assert.throws(() => run(given), { exitCode: 2 });
  }
  assert.equal(kept().length, sites.length);
});

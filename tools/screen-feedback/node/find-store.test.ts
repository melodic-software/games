import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { environmentForGit, findStore, makeStore } from "./find-store.ts";

function makeFolders(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "store-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const { XDG_STATE_HOME: before } = process.env;
  t.after(() => {
    if (before === undefined) {
      delete process.env.XDG_STATE_HOME;
    } else {
      process.env.XDG_STATE_HOME = before;
    }
  });
  process.env.XDG_STATE_HOME = join(folder, "state");
  const start = (...words: readonly string[]) =>
    execFileSync("git", ["init", "--quiet", ...words], { cwd: folder, env: environmentForGit() });
  start("first");
  mkdirSync(join(folder, "first", "deep", "er"), { recursive: true });
  start("--separate-git-dir", join(folder, "apart"), "second");
  mkdirSync(join(folder, "elsewhere"));
  return folder;
}

test("a working copy has one store, whichever of its folders asks", (t) => {
  const folder = makeFolders(t);
  const root = findStore(join(folder, "first")).folder;
  assert.equal(findStore(join(folder, "first", "deep", "er")).folder, root);
  assert.notEqual(findStore(join(folder, "second")).folder, root);
  assert.notEqual(findStore(join(folder, "elsewhere")).folder, root);
});

test("A folder with an empty .git lent its settings to every page below it.", (t) => {
  const folder = makeFolders(t);
  mkdirSync(join(folder, "elsewhere", ".git"));
  mkdirSync(join(folder, "elsewhere", "site"));
  const [above, site] = [join(folder, "elsewhere"), join(folder, "elsewhere", "site")];
  assert.notEqual(findStore(site).folder, findStore(above).folder);
});

test("only the owner can look into a store", (t) => {
  const caller = join(makeFolders(t), "first");
  const store = findStore(caller);
  makeStore(store, caller);
  assert.equal(statSync(store.folder).mode & 0o077, 0);
});

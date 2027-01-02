import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { environmentForGit, findStore, makeStore, storeIn } from "./find-store.ts";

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

test("a path is refused before it is too long for the system, and not long before", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "store-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const storeOf = (bytes: number) =>
    storeIn(join(folder, `ä${"a".repeat(bytes - Buffer.byteLength(folder) - 3)}`));
  async function canListen(socket: string): Promise<boolean> {
    const server = createServer().listen(socket);
    try {
      await once(server, "listening");
    } catch {
      return false;
    }
    server.close();
    await once(server, "close");
    return true;
  }
  let most = 90;
  const isAccepted = (bytes: number): boolean => {
    try {
      makeStore(storeOf(bytes), folder);
      return true;
    } catch (error) {
      const { message } = error as Error;
      assert.ok(message.includes(`"${storeOf(bytes).folder}" has ${bytes} bytes`), message);
      assert.equal(existsSync(storeOf(bytes).folder), false, "nothing was made");
      return false;
    }
  };
  while (isAccepted(most + 1)) {
    most += 1;
    assert.equal(await canListen(storeOf(most).socket), true, `${most} bytes`);
  }
  const tooLong = storeOf(most + 2);
  mkdirSync(tooLong.folder);
  assert.equal(await canListen(tooLong.socket), false, `${most + 2} bytes`);
});

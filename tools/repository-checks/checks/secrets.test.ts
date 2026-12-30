import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { whatIsCheckedOut } from "../outgoing-commits.ts";
import { Report } from "../report.ts";
import { listFiles } from "../repository.ts";
import { askGit, isOnThisComputer } from "../run.ts";
import { commit, put } from "../try-checks.ts";
import { checkSecrets } from "./secrets.ts";

const noScanner = !isOnThisComputer("gitleaks") && "gitleaks is not on this computer";
const holder = "libraries/kites/browser/wind.ts";

function newRepository(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "secrets-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  askGit(root, "init", "--quiet");
  put(root, "README.md", "# Kites\n");
  return root;
}
function putSecret(root: string): void {
  const token = ["ghp", "wWPw5k4aXcaT4fNP0UcnZwJUVFk6LO0pINUx"].join("_");
  put(root, holder, `const token = "${token}";\n`);
}
async function problemsIn(root: string): Promise<string> {
  const report = new Report();
  await checkSecrets({ root, files: listFiles(root), outgoing: whatIsCheckedOut(root) }, report);
  return report.problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
}

test("a scanner that fails is not a scanner that found nothing", { skip: noScanner }, async (t) => {
  const root = newRepository(t);
  put(root, ".gitleaks.toml", "[broken");
  assert.match(await problemsIn(root), /because gitleaks failed/);
});
test("a file without a secret is no problem", { skip: noScanner }, async (t) => {
  const root = newRepository(t);
  commit(root);
  assert.equal(await problemsIn(root), "");
});
test("a secret", { skip: noScanner }, async (t) => {
  const root = newRepository(t);
  putSecret(root);
  assert.match(await problemsIn(root), /wind\.ts:1 holds what looks like a secret/);
});
test("a secret that a later commit deletes", { skip: noScanner }, async (t) => {
  const root = newRepository(t);
  putSecret(root);
  commit(root);
  rmSync(join(root, holder));
  commit(root);
  assert.match(
    await problemsIn(root),
    /wind\.ts in commit \w{8} held what looks like a secret.*Do not push/,
  );
});

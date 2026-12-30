import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { whatIsCheckedOut } from "../outgoing-commits.ts";
import { Report } from "../report.ts";
import { listFiles } from "../repository.ts";
import { askGit, isOnThisComputer, run } from "../run.ts";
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
function check(root: string, ...options: string[]): string {
  const program = join(import.meta.dirname, "../commands/check.ts");
  const words = [program, "--files-only", "--root", root, ...options];
  return run(process.execPath, words, { cwd: root }).output;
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
test("a secret in the files and in the history is told once", { skip: noScanner }, async (t) => {
  const root = newRepository(t);
  putSecret(root);
  commit(root);
  const problems = (await problemsIn(root)).split("\n");
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /wind\.ts:1 holds/);
});
test("a secret in a file that Git ignores is no problem", { skip: noScanner }, async (t) => {
  const root = newRepository(t);
  put(root, ".gitignore", "browser/\n");
  putSecret(root);
  assert.equal(await problemsIn(root), "");
});
test("without a scanner, the secrets are named as not checked", async (t) => {
  const root = newRepository(t);
  putSecret(root);
  const [files, outgoing] = [listFiles(root), whatIsCheckedOut(root)];
  const searched = process.env["PATH"];
  t.after(() => {
    process.env["PATH"] = searched;
  });
  process.env["PATH"] = root;
  const report = new Report();
  await checkSecrets({ root, files, outgoing }, report);
  assert.deepEqual(report.problems, []);
  assert.match([...report.gaps.keys()].join("\n"), /secret.*gitleaks is not on this computer/);
});
test("only the hook of a commit leaves out the search", { skip: noScanner }, (t) => {
  const root = newRepository(t);
  putSecret(root);
  const found = /wind\.ts:1\n {2}holds what looks like a secret/;
  assert.match(check(root), found);
  const beforeCommit = check(root, "--before-commit");
  assert.doesNotMatch(beforeCommit, found);
  assert.match(beforeCommit, /NOT CHECKED\n {2}Whether a secret is in here\. The push hook/);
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

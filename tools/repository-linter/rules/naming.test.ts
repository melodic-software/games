import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { Report } from "../report.ts";
import { house } from "../repository.ts";
import { Selection } from "../selection.ts";
import { optionsOf, readSettings } from "../settings.ts";
import { checkNaming } from "./naming.ts";

const root = mkdtempSync(join(tmpdir(), "names-"));
after(() => rmSync(root, { recursive: true, force: true }));
const path = "libraries/counting/count.ts";
mkdirSync(join(root, "libraries/counting"), { recursive: true });
writeFileSync(
  join(root, path),
  `class TaskManager {}
interface UserInfo {}
type RowData = string;
function imageProcessor() {}
const turnCoordinator = 1;
const DEFAULT_OBJECT = 1;
const dataNow = 1;
const information = 1;
`,
);

function namesRefused(forbiddenSuffixes: readonly string[]): string[] {
  const given = readSettings(house);
  const naming = { forbiddenWords: [], forbiddenSuffixes };
  const settings = { ...given, rules: { ...given.rules, naming } };
  const report = new Report();
  checkNaming({ root, files: [path], selection: Selection.everything, settings }, report);
  return report.problems.map(({ what }) => /calls something (\w+)/.exec(what)?.[1] ?? what);
}

test("suffixes are ignored where the settings forbid none", () => {
  assert.deepEqual(namesRefused([]), []);
});

test("suffixes that the settings forbid are refused, only at the end of a name", () => {
  const suffixes = optionsOf(readSettings(house), "naming")?.forbiddenSuffixes ?? [];
  assert.deepEqual(namesRefused(suffixes), [
    "TaskManager",
    "UserInfo",
    "RowData",
    "imageProcessor",
    "turnCoordinator",
    "DEFAULT_OBJECT",
  ]);
});

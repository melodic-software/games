import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { Report } from "../report.ts";
import { house } from "../repository.ts";
import { readSettings } from "../settings.ts";
import { checkNamesInCode } from "./identifiers.ts";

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

function namesRefused(roleSuffixesBannedInNames: readonly string[]): string[] {
  const settings = { ...readSettings(house), roleSuffixesBannedInNames };
  const report = new Report();
  checkNamesInCode({ root, files: [path], settings }, report);
  return report.problems.map(({ what }) => /calls something (\w+)/.exec(what)?.[1] ?? what);
}

test("role suffixes are ignored where the settings ban none", () => {
  assert.deepEqual(namesRefused([]), []);
});

test("role suffixes that the settings ban are refused, only at the end of a name", () => {
  assert.deepEqual(namesRefused(readSettings(house).roleSuffixesBannedInNames), [
    "TaskManager",
    "UserInfo",
    "RowData",
    "imageProcessor",
    "turnCoordinator",
    "DEFAULT_OBJECT",
  ]);
});

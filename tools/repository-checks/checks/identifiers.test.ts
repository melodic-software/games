import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { Report } from "../report.ts";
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

function namesRefused(options?: Parameters<typeof checkNamesInCode>[2]): string[] {
  const report = new Report();
  checkNamesInCode({ root, files: [path] }, report, options);
  return report.problems.map(({ what }) => /calls something (\w+)/.exec(what)?.[1] ?? what);
}

test("role suffixes are ignored by default", () => {
  assert.deepEqual(namesRefused(), []);
  assert.deepEqual(namesRefused({ banRoleSuffixes: false }), []);
});

test("role suffixes are refused when asked for, only at the end of a name", () => {
  assert.deepEqual(namesRefused({ banRoleSuffixes: true }), [
    "TaskManager",
    "UserInfo",
    "RowData",
    "imageProcessor",
    "turnCoordinator",
    "DEFAULT_OBJECT",
  ]);
});

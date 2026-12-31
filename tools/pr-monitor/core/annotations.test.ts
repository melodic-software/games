import assert from "node:assert/strict";
import test from "node:test";

import {
  filterAnnotations,
  formatAnnotationsJsonl,
  parseAnnotationLevelsFlag,
  parseCheckAnnotations,
  sortAnnotations,
} from "./annotations.ts";
import {
  mapCheckItems,
  toCheckRunSummaries,
  toPrSnapshot,
  toWorkflowJobRecords,
} from "./github-mappers.ts";
import {
  extractJobLogExcerpt,
  selectFailedLogEntries,
  stripAnsiCodes,
  validateLogEntryPath,
} from "./log-extractor.ts";

test("annotations: parses, filters by severity, sorts deterministically, and formats JSONL", () => {
  const raw = [
    {
      path: "src/z.ts",
      start_line: 20,
      end_line: 22,
      annotation_level: "warning",
      title: "Unused var",
      message: "Variable x is unused",
    },
    {
      path: "src/a.ts",
      start_line: 5,
      end_line: 5,
      annotation_level: "FAILURE",
      title: "Type error",
      message: "Expected string",
      raw_details: "TS2322",
    },
    {
      path: "src/a.ts",
      start_line: 1,
      end_line: 1,
      annotation_level: "notice",
      title: "Info",
      message: "Cache miss",
    },
    { path: "src/bad.ts", annotation_level: "unknown", message: "ignored" },
    { path: "src/empty.ts", annotation_level: "failure", message: "   " },
  ];

  const parsed = [
    ...parseCheckAnnotations("lint", 101, raw),
    ...parseCheckAnnotations("build", 102, [
      {
        path: "src/b.ts",
        start_line: 10,
        end_line: 10,
        annotation_level: "failure",
        message: "Build failed",
      },
    ]),
  ];
  assert.equal(parsed.length, 4);

  const filtered = filterAnnotations(parsed, new Set(["failure", "warning"]));
  const sorted = sortAnnotations(filtered);
  assert.deepEqual(
    sorted.map((item) => `${item.checkName}:${item.path}:${item.startLine}:${item.level}`),
    ["build:src/b.ts:10:failure", "lint:src/a.ts:5:failure", "lint:src/z.ts:20:warning"],
  );

  const jsonl = formatAnnotationsJsonl(sorted);
  assert.ok(jsonl.endsWith("\n"));
  const lines = jsonl.trimEnd().split("\n");
  assert.equal(lines.length, 3);
  const reparsed = lines.map((line) => JSON.parse(line) as { readonly checkName: string });
  assert.deepEqual(
    reparsed.map((item) => item.checkName),
    ["build", "lint", "lint"],
  );

  assert.equal(formatAnnotationsJsonl([]), "");
  assert.deepEqual(parseAnnotationLevelsFlag("failure,warning,failure"), ["failure", "warning"]);
  assert.equal(parseAnnotationLevelsFlag("failure,bogus"), undefined);
});

test("log-extractor: strips ANSI optionally, bounds tail lines, and validates archive paths", () => {
  const esc = String.fromCharCode(0x1b);
  const rawLog = [
    `${esc}[32mStarting tests${esc}[0m`,
    "line 2",
    `${esc}[31m##[error]Process completed with exit code 1.${esc}[0m`,
    "final tail line",
  ].join("\n");

  assert.equal(stripAnsiCodes(`${esc}[31mred${esc}[0m`), "red");

  const stripped = extractJobLogExcerpt("test-unit/1_Run.txt", rawLog, {
    tailLines: 2,
    stripAnsi: true,
  });
  assert.equal(stripped.jobName, "test-unit");
  assert.equal(stripped.totalLines, 4);
  assert.equal(stripped.errorLineCount, 1);
  assert.equal(stripped.truncated, true);
  assert.deepEqual(stripped.lines, [
    "##[error]Process completed with exit code 1.",
    "final tail line",
  ]);

  const rawKept = extractJobLogExcerpt("test-unit/1_Run.txt", rawLog, {
    tailLines: 10,
    stripAnsi: false,
  });
  assert.equal(rawKept.truncated, false);
  assert.ok(rawKept.lines[0]?.includes(esc));

  const archive = new Map<string, string>([
    ["build/1_Compile.txt", "##[error]compile failed\n"],
    ["build-and-test/1_Test.txt", "unrelated job\n"],
    ["lint/1_Build cache.txt", "unrelated step mentioning build\n"],
    ["README.md", "ignored non-txt"],
  ]);
  const selected = selectFailedLogEntries(archive, ["build"], {
    tailLines: 20,
    stripAnsi: true,
  });
  assert.deepEqual(
    selected.map((item) => item.entryName),
    ["build/1_Compile.txt"],
  );
  assert.deepEqual(
    selectFailedLogEntries(archive, ["missing-job"], { tailLines: 20, stripAnsi: true }),
    [],
  );

  assert.equal(validateLogEntryPath("build/1_Run tests.txt").ok, true);
  assert.equal(validateLogEntryPath("../escape.txt").ok, false);
  assert.equal(validateLogEntryPath("/etc/passwd").ok, false);
  assert.equal(validateLogEntryPath("a\\b.txt").ok, false);
  assert.equal(validateLogEntryPath("C:foo.txt").ok, false);
  assert.equal(validateLogEntryPath("a//b.txt").ok, false);
  assert.equal(validateLogEntryPath("dir/").ok, false);
  assert.equal(validateLogEntryPath("bad\0name.txt").ok, false);
});

test("github-mappers: rejects Object.prototype mergeable_state keys and guards null wire items", () => {
  const snap = toPrSnapshot(
    { number: 5, state: "open", mergeable_state: "constructor", head: null },
    5,
    [null, 42, { id: 1, name: "ci", status: "completed", conclusion: "success" }],
    [null, "bad", { user: { login: "alice" }, state: "APPROVED" }],
  );
  assert.equal(snap.mergeState, "UNKNOWN");
  assert.equal(snap.checks.length, 1);
  assert.equal(snap.reviewDecision, "APPROVED");

  assert.equal(mapCheckItems([null, undefined, "str"]).length, 0);
  assert.equal(toCheckRunSummaries([null, { id: 7, name: "lint", status: "completed" }]).length, 1);
  assert.equal(
    toWorkflowJobRecords([null, { id: 9, name: "build", status: "completed" }]).length,
    1,
  );
});

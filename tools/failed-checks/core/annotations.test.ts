import assert from "node:assert/strict";
import test from "node:test";

import {
  type CheckAnnotation,
  filterAnnotations,
  formatAnnotationsJsonl,
  parseAnnotationLevelsFlag,
  parseCheckAnnotations,
  sortAnnotations,
} from "./annotations.ts";
import { toCheckRunSummaries, toWorkflowJobRecords } from "./github-mappers.ts";
import {
  extractJobLogExcerpt,
  selectFailedLogEntries,
  stripAnsiCodes,
  validateLogEntryPath,
} from "./log-extractor.ts";
import type { AnnotationLevel } from "./policy.ts";

const LEVELS: readonly AnnotationLevel[] = ["failure", "warning", "notice"];
const PATHS = ["src/a.ts", "src/b.ts", "src/z.ts", "tests/app.test.ts"] as const;
const CHECK_NAMES = ["lint", "build", "test", "typecheck"] as const;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  const chosen = items[Math.floor(rng() * items.length)];
  assert.ok(chosen !== undefined);
  return chosen;
}

function checkProperty<T>(
  name: string,
  cases: readonly T[],
  shrink: (value: T) => Iterable<T>,
  predicate: (value: T) => boolean,
): void {
  for (const sample of cases) {
    if (predicate(sample)) {
      continue;
    }
    let minimal = sample;
    let shrunk = true;
    while (shrunk) {
      shrunk = false;
      for (const candidate of shrink(minimal)) {
        if (!predicate(candidate)) {
          minimal = candidate;
          shrunk = true;
          break;
        }
      }
    }
    assert.fail(`property "${name}" failed; shrunk counterexample: ${JSON.stringify(minimal)}`);
  }
}

function* shrinkArray<T>(items: readonly T[]): Generator<T[]> {
  if (items.length > 0) {
    yield items.slice(0, Math.floor(items.length / 2));
    yield items.slice(1);
  }
}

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

test("github-mappers: guards malformed wire items for check runs and workflow jobs", () => {
  assert.equal(toCheckRunSummaries([null, { id: 7, name: "lint", status: "completed" }]).length, 1);
  assert.equal(
    toWorkflowJobRecords([null, { id: 9, name: "build", status: "completed" }]).length,
    1,
  );
  assert.equal(toCheckRunSummaries([undefined, "bad", { id: 1 }]).length, 0);
  assert.equal(toWorkflowJobRecords([undefined, 42, { name: "x" }]).length, 0);
});

test("Narrow-PBT: annotations sort idempotence, level filtering, and JSONL round-trip", () => {
  const rng = mulberry32(20261231);
  const cases = Array.from({ length: 200 }, () => {
    const count = Math.floor(rng() * 12);
    const items: CheckAnnotation[] = Array.from({ length: count }, (_, idx) => {
      const startLine = Math.floor(rng() * 200);
      return {
        checkName: pick(rng, CHECK_NAMES),
        checkRunId: 100 + idx,
        path: pick(rng, PATHS),
        startLine,
        endLine: startLine + Math.floor(rng() * 5),
        level: pick(rng, LEVELS),
        title: `T${idx}`,
        message: `msg-${Math.floor(rng() * 10)}`,
      };
    });
    const allowed = new Set<AnnotationLevel>([pick(rng, LEVELS)]);
    if (rng() > 0.5) {
      allowed.add(pick(rng, LEVELS));
    }
    return { items, allowed: [...allowed] };
  });

  checkProperty(
    "annotations filter, sort idempotence, and JSONL round-trip",
    cases,
    (sample) => [...shrinkArray(sample.items)].map((items) => ({ ...sample, items })),
    ({ items, allowed }) => {
      const levelSet = new Set<AnnotationLevel>(allowed);
      const filtered = filterAnnotations(items, levelSet);
      if (!filtered.every((item) => levelSet.has(item.level))) {
        return false;
      }
      const sortedOnce = sortAnnotations(filtered);
      const sortedTwice = sortAnnotations(sortedOnce);
      if (JSON.stringify(sortedOnce) !== JSON.stringify(sortedTwice)) {
        return false;
      }
      const jsonl = formatAnnotationsJsonl(sortedOnce);
      if (sortedOnce.length === 0) {
        return jsonl === "";
      }
      const reparsed = jsonl
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line) as CheckAnnotation);
      return JSON.stringify(reparsed) === JSON.stringify(sortedOnce);
    },
  );
});

test("Narrow-PBT: log-extractor tail bounding and ANSI stripping idempotence", () => {
  const rng = mulberry32(424242);
  const esc = String.fromCharCode(0x1b);
  const cases = Array.from({ length: 180 }, () => {
    const lineCount = Math.floor(rng() * 25);
    const lines = Array.from({ length: lineCount }, (_, idx) => {
      const prefix = rng() > 0.6 ? `${esc}[31m` : "";
      const suffix = prefix.length > 0 ? `${esc}[0m` : "";
      const marker = rng() > 0.8 ? "##[error] " : "";
      return `${prefix}${marker}line-${idx}${suffix}`;
    });
    return {
      lines,
      tailLines: Math.floor(rng() * 15),
      stripAnsi: rng() > 0.4,
    };
  });

  checkProperty(
    "log excerpt tail bound and ANSI strip idempotence",
    cases,
    (sample) => [...shrinkArray(sample.lines)].map((lines) => ({ ...sample, lines })),
    ({ lines, tailLines, stripAnsi }) => {
      const rawText = lines.join("\n");
      const excerpt = extractJobLogExcerpt("unit/1_Run.txt", rawText, { tailLines, stripAnsi });
      const effectiveLimit = Math.max(1, tailLines);
      if (excerpt.totalLines !== lines.length) {
        return false;
      }
      if (excerpt.truncated !== lines.length > effectiveLimit) {
        return false;
      }
      if (excerpt.lines.length > effectiveLimit) {
        return false;
      }
      if (stripAnsi) {
        const strippedOnce = stripAnsiCodes(rawText);
        if (stripAnsiCodes(strippedOnce) !== strippedOnce) {
          return false;
        }
        if (excerpt.lines.some((line) => line.includes(esc))) {
          return false;
        }
      }
      return true;
    },
  );
});

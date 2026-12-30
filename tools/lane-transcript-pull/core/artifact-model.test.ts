import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import {
  classifyArtifact,
  isValidRepo,
  parseArtifactName,
  safeOutputFileName,
  selectTargetArtifacts,
  validateArchiveEntryPath,
} from "./artifact-model.ts";
import { defaultPolicy, parsePolicy } from "./policy.ts";

const POLICY_EXAMPLE_PATH = join(
  import.meta.dirname,
  "../schemas/examples/transcript-pull-policy.example.json",
);

test("policy example in ../schemas/ parses cleanly and matches defaults", async () => {
  const raw = JSON.parse(await readFile(POLICY_EXAMPLE_PATH, "utf8")) as unknown;
  const parsed = parsePolicy(raw);
  assert.deepEqual(parsed, defaultPolicy());
  assert.throws(() => parsePolicy({ format: "wrong" }), /policy\.format/);
  assert.throws(() => parsePolicy({ maxArchiveBytes: 12 }), /maxArchiveBytes/);
  assert.throws(() => parsePolicy({ artifactPrefix: "BAD_PREFIX" }), /artifactPrefix/);
});

test("parseArtifactName and classifyArtifact filter expired, fork, oversized, and unnamed items", () => {
  const policy = defaultPolicy();
  assert.deepEqual(parseArtifactName("lane-transcript-work-p01-primary-2"), {
    jobId: "work-p01-primary",
    attempt: 2,
  });
  assert.equal(parseArtifactName("other-artifact-1"), undefined);
  assert.equal(parseArtifactName("lane-transcript-bad..job-1"), undefined);
  assert.equal(parseArtifactName("lane-transcript-job-0"), undefined);

  const items = [
    {
      id: 101,
      name: "lane-transcript-review-p01-primary-1",
      sizeBytes: 2048,
      expired: false,
      createdAt: "2026-12-01T00:00:00Z",
      runId: "555",
      headRepositoryId: 77,
      repositoryId: 77,
    },
    {
      id: 102,
      name: "build-logs",
      sizeBytes: 512,
      expired: false,
      createdAt: "2026-12-01T00:00:00Z",
      runId: "555",
    },
    {
      id: 103,
      name: "lane-transcript-review-p02-primary-1",
      sizeBytes: 2048,
      expired: true,
      createdAt: "2026-11-01T00:00:00Z",
      runId: "555",
    },
    {
      id: 104,
      name: "lane-transcript-review-p03-primary-1",
      sizeBytes: 2048,
      expired: false,
      createdAt: "2026-12-01T00:00:00Z",
      runId: "555",
      headRepositoryId: 99,
      repositoryId: 77,
    },
    {
      id: 105,
      name: "lane-transcript-review-p04-primary-1",
      sizeBytes: policy.maxArchiveBytes + 1,
      expired: false,
      createdAt: "2026-12-01T00:00:00Z",
      runId: "555",
    },
    {
      id: 106,
      name: "lane-transcript-review-p01-fallback-1",
      sizeBytes: 1024,
      expired: false,
      createdAt: "2026-12-01T00:00:00Z",
      runId: "556",
      headRepositoryId: 77,
      repositoryId: 77,
    },
  ];

  const classified = items.map((item) => classifyArtifact(item, policy));
  assert.equal(classified[0]?.kind, "matched");
  assert.equal(classified[1]?.kind === "ignored" && classified[1].reason, "prefix_mismatch");
  assert.equal(classified[2]?.kind === "ignored" && classified[2].reason, "expired");
  assert.equal(classified[3]?.kind === "ignored" && classified[3].reason, "fork_artifact");
  assert.equal(classified[4]?.kind === "ignored" && classified[4].reason, "oversized");

  const byRun = selectTargetArtifacts(classified, { kind: "run", runId: "555" });
  assert.deepEqual(
    byRun.map((a) => a.id),
    [101],
  );
  const byArtifact = selectTargetArtifacts(classified, { kind: "artifact", artifactId: 106 });
  assert.deepEqual(
    byArtifact.map((a) => a.id),
    [106],
  );
});

test("validateArchiveEntryPath rejects Zip Slip, absolute paths, subdirectories, and NUL bytes", () => {
  const valid = ["transcript.json.gz.sealed", "otel.jsonl.gz.sealed"];
  for (const name of valid) {
    assert.deepEqual(validateArchiveEntryPath(name), { ok: true, entryName: name });
  }

  const attacks = [
    "",
    ["..", "transcript.json.gz.sealed"].join("/"),
    ["..", "..", "etc", "passwd.sealed"].join("/"),
    "nested/transcript.json.gz.sealed",
    "/abs/transcript.json.gz.sealed",
    "\\win\\transcript.json.gz.sealed",
    "C:\\evil.sealed",
    "C:/evil.sealed",
    "transcript.json.gz.sealed\0.txt",
    "transcript.json.gz",
    ".hidden.sealed",
    "..",
  ];
  for (const attack of attacks) {
    const res = validateArchiveEntryPath(attack);
    assert.equal(res.ok, false, `expected rejection for "${attack}"`);
  }
});

test("safeOutputFileName and isValidRepo validate identifiers strictly", () => {
  assert.equal(
    safeOutputFileName("987654", 1, "work-p01-primary", "transcript.json"),
    "987654-1-work-p01-primary.transcript.json",
  );
  assert.throws(() => safeOutputFileName("0", 1, "job", "transcript.json"));
  assert.throws(() => safeOutputFileName("123", 1, "../evil", "transcript.json"));
  assert.throws(() => safeOutputFileName("123", 1, "job", "../json"));
  assert.equal(isValidRepo("melodic-software/tools"), true);
  assert.equal(isValidRepo("../escape"), false);
});

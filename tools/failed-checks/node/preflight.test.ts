import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { ProcessOutcome, ProcessRunnerPort, ProcessSpec } from "../core/ports.ts";
import {
  EXIT_PRECONDITION,
  formatMissingGh,
  locateBinary,
  probeFailedChecksCapabilities,
} from "./preflight.ts";

function makeOutcome(partial: Partial<ProcessOutcome>): ProcessOutcome {
  const stdout = partial.stdout ?? "";
  return {
    exitCode: partial.exitCode ?? 0,
    stdout,
    stdoutBytes: Buffer.from(stdout, "utf8"),
    stderr: partial.stderr ?? "",
    timedOut: partial.timedOut ?? false,
    missingBinary: partial.missingBinary ?? false,
  };
}

test("locateBinary ignores directories and non-executable files and forwards env in probes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "failed-checks-preflight-"));
  try {
    const fakeDir = join(dir, "gh");
    await mkdir(fakeDir);
    assert.equal(locateBinary("gh", dir), undefined);

    const binDir = join(dir, "bin");
    await mkdir(binDir);
    const ghPath = join(binDir, "gh");
    await writeFile(ghPath, "#!/bin/sh\necho ok\n", "utf8");
    await chmod(ghPath, 0o644);
    assert.equal(locateBinary("gh", binDir), undefined);

    await chmod(ghPath, 0o755);
    assert.equal(locateBinary("gh", binDir), ghPath);

    const seenSpecs: ProcessSpec[] = [];
    const runner: ProcessRunnerPort = {
      async run(spec) {
        seenSpecs.push(spec);
        return makeOutcome({ stdout: "gh version 2.68.0 (2026-01-01)\n" });
      },
    };
    const env = { PATH: binDir, CUSTOM_PROBE_FLAG: "yes" };
    const report = await probeFailedChecksCapabilities(runner, env);
    assert.equal(report.ok, true);
    assert.equal(report.gh.ok, true);
    if (report.gh.ok) {
      assert.equal(report.gh.version, "2.68.0");
    }
    assert.equal(seenSpecs.length, 1);
    assert.equal(seenSpecs[0]?.env?.CUSTOM_PROBE_FLAG, "yes");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("probeFailedChecksCapabilities fails fast exit 2 when gh is missing or returns non-zero", async () => {
  const runnerUnused: ProcessRunnerPort = {
    run: async () => makeOutcome({ exitCode: 1 }),
  };
  const missingReport = await probeFailedChecksCapabilities(runnerUnused, { PATH: "" });
  assert.equal(missingReport.ok, false);
  assert.equal(missingReport.gh.ok, false);
  if (!missingReport.gh.ok) {
    assert.equal(missingReport.gh.exitCode, EXIT_PRECONDITION);
    assert.ok(formatMissingGh(missingReport.gh).includes("Install:"));
  }

  const dir = await mkdtemp(join(tmpdir(), "failed-checks-broken-gh-"));
  try {
    const ghPath = join(dir, "gh");
    await writeFile(ghPath, "#!/bin/sh\nexit 1\n", "utf8");
    await chmod(ghPath, 0o755);

    const failingRunner: ProcessRunnerPort = {
      run: async () => makeOutcome({ exitCode: 1, stderr: "gh: binary broken" }),
    };
    const brokenReport = await probeFailedChecksCapabilities(failingRunner, { PATH: dir });
    assert.equal(brokenReport.ok, false);
    assert.equal(brokenReport.gh.ok, false);
    if (!brokenReport.gh.ok) {
      assert.equal(brokenReport.gh.exitCode, EXIT_PRECONDITION);
      assert.ok(brokenReport.gh.reason.includes("binary broken"));
      assert.ok(formatMissingGh(brokenReport.gh).includes("Install:"));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

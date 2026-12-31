import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { ProcessOutcome, ProcessRunnerPort, ProcessSpec } from "../core/ports.ts";
import {
  EXIT_PRECONDITION,
  formatAdvisory,
  formatMissingGh,
  locateBinary,
  probePrMonitorCapabilities,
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
  const dir = await mkdtemp(join(tmpdir(), "pr-monitor-preflight-"));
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
        if (spec.args[0] === "--version") {
          return makeOutcome({ stdout: "gh version 2.68.0 (2026-01-01)\n" });
        }
        return makeOutcome({ exitCode: 0, stdout: "Listen for GitHub events\n" });
      },
    };
    const env = { PATH: binDir, CUSTOM_PROBE_FLAG: "yes" };
    const report = await probePrMonitorCapabilities(runner, env);
    assert.equal(report.ok, true);
    assert.equal(report.transport, "event-stream");
    assert.equal(report.advisories.length, 0);
    assert.equal(seenSpecs.length, 2);
    assert.equal(seenSpecs[0]?.env?.CUSTOM_PROBE_FLAG, "yes");
    assert.equal(seenSpecs[1]?.env?.CUSTOM_PROBE_FLAG, "yes");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("probePrMonitorCapabilities fails fast exit 2 when gh is missing and degrades cleanly without gh event listen", async () => {
  const runnerUnused: ProcessRunnerPort = {
    run: async () => makeOutcome({ exitCode: 1 }),
  };
  const missingReport = await probePrMonitorCapabilities(runnerUnused, { PATH: "" });
  assert.equal(missingReport.ok, false);
  assert.equal(missingReport.transport, "unavailable");
  assert.equal(missingReport.gh.ok, false);
  if (!missingReport.gh.ok) {
    assert.equal(missingReport.gh.exitCode, EXIT_PRECONDITION);
    assert.ok(formatMissingGh(missingReport.gh).includes("Install:"));
  }

  const dir = await mkdtemp(join(tmpdir(), "pr-monitor-degrade-"));
  try {
    const ghPath = join(dir, "gh");
    await writeFile(ghPath, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(ghPath, 0o755);

    const failureCases = [
      'unknown command "event" for "gh"',
      "GitHub Event Streams preview is not enabled for this account",
      "HTTP 403 Forbidden: event streams access denied",
      "HTTP 404 Not Found: event stream endpoint unavailable",
      "ErrSubscriptionLimit: maximum number of subscriptions reached",
    ];
    for (const stderr of failureCases) {
      const runner: ProcessRunnerPort = {
        async run(spec) {
          if (spec.args[0] === "--version") {
            return makeOutcome({ stdout: "gh version 2.68.0\n" });
          }
          return makeOutcome({ exitCode: 1, stderr });
        },
      };
      const report = await probePrMonitorCapabilities(runner, { PATH: dir });
      assert.equal(report.ok, true);
      assert.equal(report.transport, "etag-304-polling");
      assert.equal(report.advisories.length, 1);
      const advisory = report.advisories[0];
      assert.equal(advisory?.code, "preferred_unavailable");
      assert.ok(advisory?.installHint.includes("Install:"));
      assert.ok(formatAdvisory(advisory).includes("Install:"));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

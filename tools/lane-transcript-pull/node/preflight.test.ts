import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { CommandProbePort, ProcessRunnerPort } from "../core/ports.ts";
import { createBinaryProbe, EXIT_MISSING_DEPENDENCY, probePullCapabilities } from "./preflight.ts";

function fakeProbe(
  responses: Readonly<
    Record<
      string,
      { readonly available: boolean; readonly version?: string; readonly detail?: string }
    >
  >,
): CommandProbePort {
  return {
    resolveBinary: async (binary) =>
      responses[`${binary} --version`]?.available ? `/usr/bin/${binary}` : undefined,
    probeCommand: async (binary, args) => {
      const key = `${binary} ${args.join(" ")}`;
      const hit = responses[key];
      if (!hit?.available) {
        return { available: false, detail: hit?.detail ?? `${key} unavailable` };
      }
      return { available: true, binaryPath: `/usr/bin/${binary}`, version: hit.version };
    },
  };
}

test("required_fail_fast: missing gh CLI fails fast with exit code 2 and Install hint", async () => {
  const report = await probePullCapabilities(
    fakeProbe({ "gh --version": { available: false, detail: "gh not found on PATH" } }),
  );
  assert.equal(report.ok, false);
  if (!report.ok) {
    assert.equal(report.exitCode, EXIT_MISSING_DEPENDENCY);
    assert.ok(report.message.includes("gh"));
    assert.ok(report.message.includes("Install:"));
  }
});

test("preferred capability available selects run_download with zero advisories", async () => {
  const report = await probePullCapabilities(
    fakeProbe({
      "gh --version": { available: true, version: "2.65.0" },
      "gh run download --help": { available: true },
    }),
  );
  assert.equal(report.ok, true);
  if (report.ok) {
    assert.equal(report.strategy, "run_download");
    assert.equal(report.advisory, undefined);
  }
});

test("preferred_graceful_degrade: missing gh run download falls back to gh api with ONE preferred_unavailable advisory", async () => {
  const report = await probePullCapabilities(
    fakeProbe({
      "gh --version": { available: true, version: "2.20.0" },
      "gh run download --help": { available: false, detail: "unknown command download" },
      "gh api --help": { available: true },
    }),
  );
  assert.equal(report.ok, true);
  if (report.ok) {
    assert.equal(report.strategy, "api_zip");
    assert.ok(report.advisory);
    assert.equal(report.advisory.code, "preferred_unavailable");
    assert.equal(report.advisory.preferred, "gh run download");
    assert.equal(report.advisory.fallback, "gh api");
    assert.ok(report.advisory.installHint.includes("gh upgrade"));
    assert.ok(report.advisory.reason.includes("unknown command download"));
  }
});

test("missing both gh run download and gh api fails with exit code 2", async () => {
  const report = await probePullCapabilities(
    fakeProbe({
      "gh --version": { available: true, version: "2.0.0" },
      "gh run download --help": { available: false, detail: "missing" },
      "gh api --help": { available: false, detail: "missing api" },
    }),
  );
  assert.equal(report.ok, false);
  if (!report.ok) {
    assert.equal(report.exitCode, EXIT_MISSING_DEPENDENCY);
  }
});

test("createBinaryProbe ignores directories on PATH and forwards custom env to runner", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "lane-probe-path-"));
  try {
    const dirWithSubdir = join(tmp, "bin-dir");
    const dirWithFile = join(tmp, "bin-real");
    await mkdir(join(dirWithSubdir, "gh"), { recursive: true });
    await mkdir(dirWithFile, { recursive: true });
    const fakeGh = join(dirWithFile, "gh");
    await writeFile(fakeGh, "#!/bin/sh\n", { mode: 0o755 });
    await chmod(fakeGh, 0o755);

    let receivedEnv: Readonly<Record<string, string | undefined>> | undefined;
    const runner: ProcessRunnerPort = {
      exec: async (_command, _args, options) => {
        receivedEnv = options?.env;
        return {
          code: 0,
          stdoutText: "gh version 2.65.0\n",
          stdoutBytes: new Uint8Array(0),
          stderrText: "",
          timedOut: false,
          notFound: false,
        };
      },
    };
    const customEnv = { PATH: `${dirWithSubdir}:${dirWithFile}`, CUSTOM_FLAG: "yes" };
    const probe = createBinaryProbe(runner, customEnv);
    assert.equal(await probe.resolveBinary("gh"), fakeGh);
    const res = await probe.probeCommand("gh", ["--version"]);
    assert.equal(res.available, true);
    assert.equal(receivedEnv?.CUSTOM_FLAG, "yes");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

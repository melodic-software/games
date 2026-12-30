import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

import type { ProcessExecPort, ProcessExecResult, ProcessExecSpec } from "../core/ports.ts";
import { createBuiltinCatalog } from "../core/provider-catalog.ts";
import {
  EXIT_PRECONDITION,
  formatCapabilityAdvisory,
  formatMissingProvider,
  locateSafeBinary,
  probeProviderCapability,
  resolveProviderBinary,
} from "./preflight.ts";

function fakeResult(partial: Partial<ProcessExecResult>): ProcessExecResult {
  return {
    exitCode: partial.exitCode ?? 0,
    stdout: partial.stdout ?? "",
    stderr: partial.stderr ?? "",
    timedOut: partial.timedOut ?? false,
    aborted: partial.aborted ?? false,
    missingBinary: partial.missingBinary ?? false,
    truncated: partial.truncated ?? false,
  };
}

test("locateSafeBinary blocks directories, non-executables, relative PATH entries, and workspace hijack binaries", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-runner-preflight-"));
  try {
    const workspace = join(root, "workspace");
    const safeBin = join(root, "safe-bin");
    await mkdir(workspace);
    await mkdir(safeBin);

    await mkdir(join(safeBin, "codex"));
    assert.equal(locateSafeBinary("codex", safeBin, workspace), undefined);

    const geminiPath = join(safeBin, "gemini");
    await writeFile(geminiPath, "#!/bin/sh\necho 1.0.0\n", "utf8");
    await chmod(geminiPath, 0o644);
    assert.equal(locateSafeBinary("gemini", safeBin, workspace), undefined);

    const evilWorkspaceBin = join(workspace, "gemini");
    await writeFile(evilWorkspaceBin, "#!/bin/sh\necho pwned\n", "utf8");
    await chmod(evilWorkspaceBin, 0o755);
    assert.equal(locateSafeBinary("gemini", `.${delimiter}./workspace`, workspace), undefined);
    assert.equal(locateSafeBinary("gemini", workspace, workspace), undefined);

    await chmod(geminiPath, 0o755);
    assert.equal(
      locateSafeBinary("gemini", `.${delimiter}${workspace}${delimiter}${safeBin}`, workspace),
      geminiPath,
    );

    const descriptor = createBuiltinCatalog().get("gemini");
    assert.ok(descriptor !== undefined);
    const blocked = resolveProviderBinary(descriptor, {
      env: { PATH: "" },
      workspaceDir: workspace,
      binaryOverride: evilWorkspaceBin,
      binaryFromCli: false,
    });
    assert.equal(blocked.ok, false);

    const allowedCli = resolveProviderBinary(descriptor, {
      env: { PATH: "" },
      workspaceDir: workspace,
      binaryOverride: evilWorkspaceBin,
      binaryFromCli: true,
    });
    assert.equal(allowedCli.ok, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("probeProviderCapability fails fast exit 2 when missing and degrades to text with advisory when JSONL unsupported", async () => {
  const catalog = createBuiltinCatalog();
  const codex = catalog.get("codex");
  assert.ok(codex !== undefined);

  const unusedExec: ProcessExecPort = {
    run: async () => fakeResult({ exitCode: 1 }),
  };
  const missing = await probeProviderCapability(codex, { env: { PATH: "" } }, unusedExec);
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.exitCode, EXIT_PRECONDITION);
    assert.ok(missing.installHint.startsWith("Install: "));
    assert.ok(formatMissingProvider(missing).includes("Install: "));
  }

  const root = await mkdtemp(join(tmpdir(), "agent-runner-probe-"));
  try {
    const binDir = join(root, "bin");
    await mkdir(binDir);
    const codexBin = join(binDir, "codex");
    await writeFile(codexBin, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(codexBin, 0o755);

    const seenSpecs: ProcessExecSpec[] = [];
    const jsonlExec: ProcessExecPort = {
      async run(spec) {
        seenSpecs.push(spec);
        if (spec.args[0] === "--version") {
          return fakeResult({ stdout: "codex 0.42.1\n" });
        }
        return fakeResult({ stdout: "Usage: codex exec [--json] [--sandbox]\n" });
      },
    };
    const okJsonl = await probeProviderCapability(
      codex,
      { env: { PATH: binDir, PROBE_TOKEN: "present" } },
      jsonlExec,
    );
    assert.equal(okJsonl.ok, true);
    if (okJsonl.ok) {
      assert.equal(okJsonl.version, "0.42.1");
      assert.equal(okJsonl.streamFormat, "jsonl");
      assert.equal(okJsonl.advisories.length, 0);
    }
    assert.equal(seenSpecs[0]?.env?.PROBE_TOKEN, "present");

    const textFallbackExec: ProcessExecPort = {
      async run(spec) {
        if (spec.args[0] === "--version") {
          return fakeResult({ stdout: "codex 0.1.0\n" });
        }
        return fakeResult({ exitCode: 1, stderr: "unknown flag --json" });
      },
    };
    const degraded = await probeProviderCapability(
      codex,
      { env: { PATH: binDir } },
      textFallbackExec,
    );
    assert.equal(degraded.ok, true);
    if (degraded.ok) {
      assert.equal(degraded.streamFormat, "text");
      assert.equal(degraded.advisories.length, 1);
      const advisory = degraded.advisories[0];
      assert.equal(advisory?.code, "preferred_unavailable");
      assert.ok(advisory !== undefined && formatCapabilityAdvisory(advisory).includes("Install: "));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

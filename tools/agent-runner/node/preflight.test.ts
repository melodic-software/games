import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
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
  sanitizePath,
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
        return fakeResult({
          stdout: "Usage: codex exec [--json] [--sandbox]\n",
        });
      },
    };
    const okJsonl = await probeProviderCapability(
      codex,
      {
        env: {
          PATH: binDir,
          HOME: "/tmp/test-home",
          XDG_CONFIG_HOME: "/tmp/xdg",
          PROBE_TOKEN: "must-be-stripped",
          OPENAI_API_KEY: "must-be-stripped",
          CODEX_API_KEY: "must-be-stripped",
        },
      },
      jsonlExec,
    );
    assert.equal(okJsonl.ok, true);
    if (okJsonl.ok) {
      assert.equal(okJsonl.version, "0.42.1");
      assert.equal(okJsonl.streamFormat, "jsonl");
      assert.equal(okJsonl.advisories.length, 0);
    }
    assert.equal(seenSpecs[0]?.env?.HOME, "/tmp/test-home");
    assert.equal(seenSpecs[0]?.env?.XDG_CONFIG_HOME, "/tmp/xdg");
    assert.equal(Object.hasOwn(seenSpecs[0]?.env ?? {}, "PROBE_TOKEN"), false);
    assert.equal(Object.hasOwn(seenSpecs[0]?.env ?? {}, "OPENAI_API_KEY"), false);
    assert.equal(Object.hasOwn(seenSpecs[0]?.env ?? {}, "CODEX_API_KEY"), false);

    const abortedHelpExec: ProcessExecPort = {
      async run(spec) {
        if (spec.args[0] === "--version") {
          return fakeResult({ stdout: "codex 1.0.0\n" });
        }
        return fakeResult({ exitCode: null, aborted: true });
      },
    };
    const abortedHelp = await probeProviderCapability(
      codex,
      { env: { PATH: binDir } },
      abortedHelpExec,
    );
    assert.equal(abortedHelp.ok, false);
    if (!abortedHelp.ok) {
      assert.equal(abortedHelp.reason, "interrupted");
    }

    const abortedVersionExec: ProcessExecPort = {
      async run() {
        return fakeResult({ exitCode: null, aborted: true });
      },
    };
    const abortedVersion = await probeProviderCapability(
      codex,
      { env: { PATH: binDir } },
      abortedVersionExec,
    );
    assert.equal(abortedVersion.ok, false);
    if (!abortedVersion.ok) {
      assert.equal(abortedVersion.reason, "interrupted");
    }

    const timedOutHelpExec: ProcessExecPort = {
      async run(spec) {
        if (spec.args[0] === "--version") {
          return fakeResult({ stdout: "codex 1.0.0\n" });
        }
        return fakeResult({ exitCode: null, timedOut: true });
      },
    };
    const timedOutHelp = await probeProviderCapability(
      codex,
      { env: { PATH: binDir } },
      timedOutHelpExec,
    );
    assert.equal(timedOutHelp.ok, true);
    if (timedOutHelp.ok) {
      assert.equal(timedOutHelp.streamFormat, "text");
      assert.ok(timedOutHelp.advisories[0]?.reason.includes("timed out"));
    }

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

test("sanitizePath and probes block workspace symlinks to outside interpreters and planted workspace node for env launchers", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-runner-path-safety-"));
  try {
    const workspace = join(root, "workspace");
    const wsBin = join(workspace, "node_modules", ".bin");
    const safeBin = join(root, "safe-bin");
    await mkdir(wsBin, { recursive: true });
    await mkdir(safeBin);

    const wsSymlink = join(wsBin, "codex");
    await symlink(process.execPath, wsSymlink);

    assert.equal(sanitizePath(`::.${delimiter}${wsBin}${delimiter}${safeBin}`, workspace), safeBin);
    assert.equal(locateSafeBinary("codex", wsBin, workspace), undefined);

    const codex = createBuiltinCatalog().get("codex");
    assert.ok(codex !== undefined);
    const blockedOverride = resolveProviderBinary(codex, {
      env: { PATH: "" },
      workspaceDir: workspace,
      binaryOverride: wsSymlink,
      binaryFromCli: false,
    });
    assert.equal(blockedOverride.ok, false);

    const plantedNode = join(workspace, "node");
    await writeFile(plantedNode, "#!/bin/sh\necho PLANTED_NODE_HIJACK >&2\nexit 99\n", "utf8");
    await chmod(plantedNode, 0o755);

    const launcher = join(safeBin, "codex");
    await writeFile(
      launcher,
      [
        "#!/usr/bin/env node",
        "const args = process.argv.slice(2);",
        "if (args[0] === '--version') { console.log('codex 2.0.0'); process.exit(0); }",
        "if (args.includes('--help')) { console.log('codex exec --json'); process.exit(0); }",
        "process.exit(0);",
      ].join("\n"),
      "utf8",
    );
    await chmod(launcher, 0o755);

    const poisonedPath = [workspace, wsBin, safeBin, dirname(process.execPath), "/usr/bin"].join(
      delimiter,
    );
    const check = await probeProviderCapability(codex, {
      env: { PATH: poisonedPath },
      workspaceDir: workspace,
    });
    assert.equal(check.ok, true);
    if (check.ok) {
      assert.equal(check.resolvedPath, launcher);
      assert.equal(check.version, "2.0.0");
      assert.equal(check.streamFormat, "jsonl");
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

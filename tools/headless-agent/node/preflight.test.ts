import assert from "node:assert/strict";
import { access, chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test from "node:test";

import { createBuiltinCatalog } from "../core/harness-catalog.ts";
import { PreconditionError } from "../core/invocation.ts";
import type { ProcessExecPort, ProcessExecResult, ProcessExecSpec } from "../core/ports.ts";
import {
  compareSemver,
  EXIT_PRECONDITION,
  formatCapabilityAdvisory,
  formatMissingHarness,
  isPathInsideWorkspace,
  locateSafeBinary,
  probeHarnessCapability,
  resolveExecutableSuffixes,
  resolveHarnessBinary,
  resolveWorkspaceTrustRoot,
  sanitizeEnvWithPath,
  sanitizePath,
} from "./preflight.ts";

function fakeResult(partial: Partial<ProcessExecResult>): ProcessExecResult {
  return {
    exitCode: partial.exitCode ?? 0,
    signal: partial.signal ?? null,
    stdout: partial.stdout ?? "",
    stderr: partial.stderr ?? "",
    timedOut: partial.timedOut ?? false,
    aborted: partial.aborted ?? false,
    missingBinary: partial.missingBinary ?? false,
    truncated: partial.truncated ?? false,
  };
}

test("locateSafeBinary blocks directories, non-executables, relative PATH entries, and workspace hijack binaries", async () => {
  const root = await mkdtemp(join(tmpdir(), "headless-agent-preflight-"));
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
    const blocked = resolveHarnessBinary(descriptor, {
      env: { PATH: "" },
      workspaceDir: workspace,
      binaryOverride: evilWorkspaceBin,
      binaryFromCli: false,
    });
    assert.equal(blocked.ok, false);

    const allowedCli = resolveHarnessBinary(descriptor, {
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

test("resolveWorkspaceTrustRoot walks up to outermost .git and blocks root node_modules/.bin from nested package cwd", async () => {
  const root = await mkdtemp(join(tmpdir(), "headless-agent-nested-root-"));
  try {
    const repoRoot = join(root, "repo");
    const nestedPkg = join(repoRoot, "packages", "app");
    const rootBin = join(repoRoot, "node_modules", ".bin");
    const safeBin = join(root, "safe-bin");
    await mkdir(join(repoRoot, ".git"), { recursive: true });
    await mkdir(nestedPkg, { recursive: true });
    await mkdir(rootBin, { recursive: true });
    await mkdir(safeBin, { recursive: true });

    const trustRoot = resolveWorkspaceTrustRoot(nestedPkg);
    assert.equal(trustRoot, resolveWorkspaceTrustRoot(repoRoot));

    const plantedCodex = join(rootBin, "codex");
    await writeFile(plantedCodex, "#!/bin/sh\necho HIJACK\nexit 99\n", "utf8");
    await chmod(plantedCodex, 0o755);

    const plantedNode = join(rootBin, "node");
    await writeFile(plantedNode, "#!/bin/sh\necho NODE_HIJACK >&2\nexit 98\n", "utf8");
    await chmod(plantedNode, 0o755);

    const safeCodex = join(safeBin, "codex");
    await writeFile(
      safeCodex,
      [
        "#!/usr/bin/env node",
        "const args = process.argv.slice(2);",
        "if (args[0] === '--version') { console.log('codex 2.0.0'); process.exit(0); }",
        "if (args.includes('--help')) { console.log('codex exec --json'); process.exit(0); }",
        "process.exit(0);",
      ].join("\n"),
      "utf8",
    );
    await chmod(safeCodex, 0o755);

    assert.equal(sanitizePath(`${rootBin}${delimiter}${safeBin}`, trustRoot), safeBin);
    assert.equal(
      locateSafeBinary("codex", `${rootBin}${delimiter}${safeBin}`, trustRoot),
      safeCodex,
    );

    const codex = createBuiltinCatalog().get("codex");
    assert.ok(codex !== undefined);
    const check = await probeHarnessCapability(codex, {
      env: {
        PATH: [rootBin, safeBin, dirname(process.execPath), "/usr/bin"].join(delimiter),
      },
      workspaceDir: trustRoot,
    });
    assert.equal(check.ok, true);
    if (check.ok) {
      assert.equal(check.resolvedPath, safeCodex);
    }

    const blockedOverride = resolveHarnessBinary(codex, {
      env: { PATH: "" },
      workspaceDir: trustRoot,
      binaryOverride: plantedCodex,
      binaryFromCli: false,
    });
    assert.equal(blockedOverride.ok, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Windows PATHEXT ordering prefers .exe and .cmd before extensionless npm shell shims", async () => {
  assert.deepEqual(resolveExecutableSuffixes("win32", ".EXE;.CMD;.BAT"), [
    ".exe",
    ".cmd",
    ".bat",
    "",
  ]);
  assert.deepEqual(resolveExecutableSuffixes("linux", ".EXE;.CMD"), [""]);

  const root = await mkdtemp(join(tmpdir(), "headless-agent-win32-pathext-"));
  try {
    const binDir = join(root, "npm-bin");
    await mkdir(binDir);
    const bareShim = join(binDir, "codex");
    const cmdShim = join(binDir, "codex.cmd");
    const exeBin = join(binDir, "codex.exe");
    await writeFile(bareShim, "#!/bin/sh\n", "utf8");
    await writeFile(cmdShim, "@echo off\r\n", "utf8");
    await writeFile(exeBin, "MZ", "utf8");

    const pickedExe = locateSafeBinary("codex", binDir, undefined, {
      platform: "win32",
      pathExt: ".EXE;.CMD;.BAT",
    });
    assert.equal(pickedExe, exeBin);

    await rm(exeBin);
    const pickedCmd = locateSafeBinary("codex", binDir, undefined, {
      platform: "win32",
      pathExt: ".EXE;.CMD;.BAT",
    });
    assert.equal(pickedCmd, cmdShim);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("probeHarnessCapability enforces minVersion for gemini isolation and degrades cleanly when JSONL unsupported", async () => {
  assert.equal(compareSemver("0.39.1", "0.39.1"), 0);
  assert.equal(compareSemver("0.39.1-preview.0", "0.39.1"), -1);
  assert.equal(compareSemver("0.39.0", "0.39.1"), -1);
  assert.equal(compareSemver("0.40.0", "0.39.1"), 1);
  assert.equal(compareSemver("1.0.0", "0.39.1"), 1);

  const catalog = createBuiltinCatalog();
  const codex = catalog.get("codex");
  const gemini = catalog.get("gemini");
  assert.ok(codex !== undefined && gemini !== undefined);

  const unusedExec: ProcessExecPort = {
    run: async () => fakeResult({ exitCode: 1 }),
  };
  const missing = await probeHarnessCapability(codex, { env: { PATH: "" } }, unusedExec);
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.exitCode, EXIT_PRECONDITION);
    assert.ok(missing.installHint.startsWith("Install: "));
    assert.ok(formatMissingHarness(missing).includes("Install: "));
  }

  const root = await mkdtemp(join(tmpdir(), "headless-agent-probe-"));
  try {
    const binDir = join(root, "bin");
    await mkdir(binDir);
    const codexBin = join(binDir, "codex");
    const geminiBin = join(binDir, "gemini");
    await writeFile(codexBin, "#!/bin/sh\nexit 0\n", "utf8");
    await writeFile(geminiBin, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(codexBin, 0o755);
    await chmod(geminiBin, 0o755);

    const oldGeminiExec: ProcessExecPort = {
      async run() {
        return fakeResult({ stdout: "0.38.9\n" });
      },
    };
    const oldGemini = await probeHarnessCapability(
      gemini,
      { env: { PATH: binDir } },
      oldGeminiExec,
    );
    assert.equal(oldGemini.ok, false);
    if (!oldGemini.ok) {
      assert.equal(oldGemini.exitCode, EXIT_PRECONDITION);
      assert.ok(oldGemini.reason.includes("0.39.1"));
    }

    const unparsableGeminiExec: ProcessExecPort = {
      async run() {
        return fakeResult({ stdout: "gemini dev build\n" });
      },
    };
    const unparsableGemini = await probeHarnessCapability(
      gemini,
      { env: { PATH: binDir } },
      unparsableGeminiExec,
    );
    assert.equal(unparsableGemini.ok, false);

    for (const rejectedCase of [
      { label: "0.39.1-preview.0", stdout: "0.39.1-preview.0\n", stderr: "" },
      { label: "0.40.0-preview.0", stdout: "0.40.0-preview.0\n", stderr: "" },
      { label: "stderr-only version", stdout: "", stderr: "0.39.1\n" },
      { label: "stderr node version fallback", stdout: "gemini dev\n", stderr: "Node 22.12.0\n" },
      { label: "ambiguous stdout", stdout: "node 22.12.0\ngemini 0.39.1\n", stderr: "" },
    ]) {
      const rejectedExec: ProcessExecPort = {
        async run() {
          return fakeResult({ stdout: rejectedCase.stdout, stderr: rejectedCase.stderr });
        },
      };
      const rejected = await probeHarnessCapability(
        gemini,
        { env: { PATH: binDir } },
        rejectedExec,
      );
      assert.equal(rejected.ok, false, `expected minVersion gate to reject ${rejectedCase.label}`);
      if (!rejected.ok) {
        assert.equal(rejected.exitCode, EXIT_PRECONDITION);
      }
    }

    const newGeminiExec: ProcessExecPort = {
      async run(spec) {
        if (spec.args[0] === "--version") {
          return fakeResult({ stdout: "0.39.1\n" });
        }
        return fakeResult({
          stdout: "Usage: gemini --output-format stream-json\n",
        });
      },
    };
    const okGemini = await probeHarnessCapability(gemini, { env: { PATH: binDir } }, newGeminiExec);
    assert.equal(okGemini.ok, true);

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
    const okJsonl = await probeHarnessCapability(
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
    assert.equal(seenSpecs[0]?.env.HOME, "/tmp/test-home");
    assert.equal(seenSpecs[0]?.env.XDG_CONFIG_HOME, "/tmp/xdg");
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
    const abortedHelp = await probeHarnessCapability(
      codex,
      { env: { PATH: binDir } },
      abortedHelpExec,
    );
    assert.equal(abortedHelp.ok, false);
    if (!abortedHelp.ok) {
      assert.equal(abortedHelp.reason, "interrupted");
    }

    const timedOutHelpExec: ProcessExecPort = {
      async run(spec) {
        if (spec.args[0] === "--version") {
          return fakeResult({ stdout: "codex 1.0.0\n" });
        }
        return fakeResult({ exitCode: null, timedOut: true });
      },
    };
    const timedOutHelp = await probeHarnessCapability(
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
    const degraded = await probeHarnessCapability(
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

test("sanitizePath and probes block workspace symlinks to outside interpreters and planted workspace node", async () => {
  const root = await mkdtemp(join(tmpdir(), "headless-agent-path-safety-"));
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
    const blockedOverride = resolveHarnessBinary(codex, {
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
    const check = await probeHarnessCapability(codex, {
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

test("probes use neutral cwd outside workspace trust root, apply isolationSettingsFile, and emit unverified isolation advisory for antigravity", async () => {
  const root = await mkdtemp(join(tmpdir(), "headless-agent-probe-cwd-"));
  try {
    const workspace = join(root, "repo");
    const binDir = join(root, "bin");
    await mkdir(join(workspace, ".git"), { recursive: true });
    await mkdir(binDir, { recursive: true });

    const geminiBin = join(binDir, "gemini");
    const agyBin = join(binDir, "agy");
    await writeFile(geminiBin, "#!/bin/sh\nexit 0\n", "utf8");
    await writeFile(agyBin, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(geminiBin, 0o755);
    await chmod(agyBin, 0o755);

    const trustRoot = resolveWorkspaceTrustRoot(workspace);
    const catalog = createBuiltinCatalog();
    const gemini = catalog.get("gemini");
    const agy = catalog.get("antigravity");
    assert.ok(gemini !== undefined && agy !== undefined);

    const seenSpecs: ProcessExecSpec[] = [];
    const seenSettingsContents: string[] = [];
    const probeExec: ProcessExecPort = {
      async run(spec) {
        seenSpecs.push(spec);
        const settingsPath = spec.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH;
        if (settingsPath !== undefined) {
          seenSettingsContents.push(await readFile(settingsPath, "utf8"));
        }
        if (spec.args[0] === "--version") {
          return fakeResult({ stdout: "0.39.1\n" });
        }
        return fakeResult({ stdout: "--output-format stream-json\n" });
      },
    };

    const geminiCheck = await probeHarnessCapability(
      gemini,
      { env: { PATH: binDir }, workspaceDir: trustRoot },
      probeExec,
    );
    assert.equal(geminiCheck.ok, true);
    assert.equal(seenSpecs.length, 2);
    for (const spec of seenSpecs) {
      assert.ok(spec.cwd !== undefined, "probe must set an explicit neutral cwd");
      assert.equal(
        isPathInsideWorkspace(trustRoot, spec.cwd),
        false,
        `probe cwd ${spec.cwd} must be outside workspace trust root ${trustRoot}`,
      );
      assert.ok(spec.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH !== undefined);
    }
    assert.equal(seenSettingsContents.length, 2);
    const parsedSettings = JSON.parse(seenSettingsContents[0] ?? "{}") as {
      readonly hooksConfig?: { readonly enabled?: boolean };
      readonly mcp?: { readonly allowed?: readonly string[] };
    };
    assert.equal(parsedSettings.hooksConfig?.enabled, false);
    assert.deepEqual(parsedSettings.mcp?.allowed, ["__none__"]);

    const probeCwd = seenSpecs[0]?.cwd;
    const probeIsoFile = seenSpecs[0]?.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH;
    assert.ok(probeCwd !== undefined && probeIsoFile !== undefined);
    await assert.rejects(access(probeCwd));
    await assert.rejects(access(probeIsoFile));

    const agySpecs: ProcessExecSpec[] = [];
    const agyCheck = await probeHarnessCapability(
      agy,
      { env: { PATH: binDir }, workspaceDir: trustRoot },
      {
        async run(spec) {
          agySpecs.push(spec);
          if (spec.args[0] === "--version") {
            return fakeResult({ stdout: "1.6.6\n" });
          }
          return fakeResult({ stdout: "--output-format stream-json\n" });
        },
      },
    );
    assert.equal(agyCheck.ok, true);
    if (agyCheck.ok) {
      const isoAdvisory = agyCheck.advisories.find(
        (item) => item.code === "workspace_isolation_unverified",
      );
      assert.ok(isoAdvisory !== undefined);
      assert.ok(formatCapabilityAdvisory(isoAdvisory).includes("workspace_isolation_unverified"));
    }
    for (const spec of agySpecs) {
      assert.ok(spec.cwd !== undefined);
      assert.equal(isPathInsideWorkspace(trustRoot, spec.cwd), false);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("sanitizeEnvWithPath and probes fail closed when PATH is unset or workspace-only so planted ./node cannot run", async () => {
  const root = await mkdtemp(join(tmpdir(), "headless-agent-empty-path-"));
  try {
    const workspace = join(root, "ws");
    const safeBin = join(root, "safe-bin");
    const marker = join(root, "planted-node-ran.txt");
    await mkdir(workspace);
    await mkdir(safeBin);

    assert.throws(() => sanitizeEnvWithPath({}, workspace), PreconditionError);
    assert.throws(() => sanitizeEnvWithPath({ PATH: "" }, workspace), PreconditionError);
    assert.throws(
      () => sanitizeEnvWithPath({ PATH: `${workspace}${delimiter}.` }, workspace),
      PreconditionError,
    );

    const plantedNode = join(workspace, "node");
    await writeFile(
      plantedNode,
      `#!/bin/sh\necho HIJACK > ${JSON.stringify(marker)}\nexit 0\n`,
      "utf8",
    );
    await chmod(plantedNode, 0o755);

    const launcher = join(safeBin, "codex");
    await writeFile(launcher, "#!/usr/bin/env node\nconsole.log('codex 1.0.0');\n", "utf8");
    await chmod(launcher, 0o755);

    const codex = createBuiltinCatalog().get("codex");
    assert.ok(codex !== undefined);

    for (const badEnv of [{}, { PATH: workspace }] as const) {
      const check = await probeHarnessCapability(codex, {
        env: badEnv,
        workspaceDir: workspace,
        binaryOverride: launcher,
        binaryFromCli: true,
      });
      assert.equal(check.ok, false);
      if (!check.ok) {
        assert.equal(check.exitCode, EXIT_PRECONDITION);
        assert.ok(check.reason.includes("PATH"));
      }
    }
    await assert.rejects(access(marker));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

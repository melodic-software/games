import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { BinaryProbePort, ExecOutcome, ExecSpec, ProcessRunnerPort } from "../core/ports.ts";
import {
  createBinaryProbe,
  EXIT_MISSING_DEPENDENCY,
  formatMissingDependency,
  GITLEAKS_DEP,
  probeDependency,
  probeOcrDependencies,
  probeScannerCapability,
} from "./preflight.ts";

function fakeProbe(
  binaries: Readonly<Record<string, { readonly path: string; readonly version?: string }>>,
): BinaryProbePort {
  return {
    locate: async (binary) => binaries[binary]?.path,
    checkVersion: async (binary) => {
      const hit = binaries[binary];
      if (!hit) {
        return { found: false, detail: `${binary} not found on PATH` };
      }
      return hit.version === undefined
        ? { found: true, resolvedPath: hit.path }
        : { found: true, resolvedPath: hit.path, version: hit.version };
    },
  };
}

test("missing gitleaks degrades gracefully to vendored catalog with preferred_unavailable advisory", async () => {
  const result = await probeScannerCapability(fakeProbe({}));
  assert.equal(result.mode, "vendored-catalog");
  assert.equal(result.check.ok, false);
  assert.ok(result.advisory);
  assert.equal(result.advisory.code, "preferred_unavailable");
  assert.equal(result.advisory.preferred, "gitleaks CLI");
  assert.ok(result.advisory.fallback.includes("gitleaks-rules.json"));
  assert.ok(result.advisory.tradeOff.length > 0);
  assert.ok(result.advisory.installHint.includes("gitleaks"));
});

test("installed gitleaks selects gitleaks mode with no advisory", async () => {
  const result = await probeScannerCapability(
    fakeProbe({ gitleaks: { path: "/usr/local/bin/gitleaks", version: "8.30.1" } }),
  );
  assert.equal(result.mode, "gitleaks");
  assert.equal(result.check.ok, true);
  assert.equal(result.advisory, undefined);
});

test("OCR dependencies fail fast with exit code 2 and exact Install hints when missing", async () => {
  const missingBoth = await probeOcrDependencies(fakeProbe({}));
  assert.equal(missingBoth.ok, false);
  assert.equal(missingBoth.failures.length, 2);
  for (const failure of missingBoth.failures) {
    assert.equal(failure.mode, "opt_in_fail_fast");
    assert.equal(failure.exitCode, EXIT_MISSING_DEPENDENCY);
    assert.ok(formatMissingDependency(failure).includes("Install:"));
  }

  const missingTesseract = await probeOcrDependencies(
    fakeProbe({ ffmpeg: { path: "/usr/bin/ffmpeg", version: "7.0.0" } }),
  );
  assert.equal(missingTesseract.ok, false);
  assert.equal(missingTesseract.failures.length, 1);
  assert.equal(missingTesseract.failures[0]?.binary, "tesseract");

  const check = await probeDependency(GITLEAKS_DEP, fakeProbe({}));
  assert.equal(check.ok, false);
  if (!check.ok) {
    assert.equal(check.mode, "preferred_graceful_degrade");
  }
});

test("createBinaryProbe skips directories on PATH and forwards custom env to runner", async () => {
  const dir = await mkdtemp(join(tmpdir(), "text-redactor-probe-"));
  try {
    await mkdir(join(dir, "gitleaks"));
    const realBin = join(dir, "fake-tool");
    await writeFile(realBin, "#!/bin/sh\necho 2.3.4\n", "utf8");
    await chmod(realBin, 0o755);

    const calls: ExecSpec[] = [];
    const runner: ProcessRunnerPort = {
      run: async (spec): Promise<ExecOutcome> => {
        calls.push(spec);
        return {
          exitCode: 0,
          stdout: "2.3.4\n",
          stderr: "",
          timedOut: false,
          missingBinary: false,
        };
      },
    };
    const customEnv: NodeJS.ProcessEnv = { PATH: dir, CUSTOM_FLAG: "yes" };
    const probe = createBinaryProbe(runner, customEnv);

    assert.equal(await probe.locate("gitleaks"), undefined);
    assert.equal(await probe.locate("fake-tool"), realBin);

    const res = await probe.checkVersion("fake-tool", ["--version"]);
    assert.equal(res.found, true);
    assert.equal(res.version, "2.3.4");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.env, customEnv);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

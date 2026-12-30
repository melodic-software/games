import assert from "node:assert/strict";
import test from "node:test";

import type { BinaryProbePort } from "../core/ports.ts";
import {
  checkDependency,
  compareVersions,
  EXIT_MISSING_DEPENDENCY,
  formatDependencyFailure,
  IMAGEMAGICK_DEP,
  negotiateCapability,
  REQUIRED_MEDIA_DEPS,
} from "./preflight.ts";

function fakeProbe(
  available: Readonly<Record<string, { readonly path: string; readonly version?: string }>>,
): BinaryProbePort {
  return {
    locate: async (binary) => available[binary]?.path,
    runVersionCheck: async (binary) => {
      const hit = available[binary];
      if (!hit) {
        return { found: false, detail: `${binary} not found on PATH` };
      }
      return hit.version === undefined
        ? { found: true, resolvedPath: hit.path }
        : { found: true, resolvedPath: hit.path, version: hit.version };
    },
  };
}

test("compareVersions handles multi-segment numeric versions", () => {
  assert.equal(compareVersions("2025.03.10", "2025.03.10"), 0);
  assert.equal(compareVersions("6.1.2", "6.0.9"), 1);
  assert.equal(compareVersions("5.2", "5.3.0"), -1);
});

test("checkDependency fails fast with exit code 2 and install hint when required binary is missing or outdated", async () => {
  const probe = fakeProbe({ ffmpeg: { path: "/usr/bin/ffmpeg", version: "5.1.0" } });
  const ytSpec = REQUIRED_MEDIA_DEPS[0];
  assert.ok(ytSpec);

  const missing = await checkDependency(ytSpec, probe);
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.exitCode, EXIT_MISSING_DEPENDENCY);
    assert.equal(missing.binary, "yt-dlp");
    assert.ok(missing.installHint.includes("yt-dlp"));
    assert.ok(formatDependencyFailure(missing).includes("Install:"));
  }

  const ffmpegSpec = REQUIRED_MEDIA_DEPS[1];
  assert.ok(ffmpegSpec);
  const outdated = await checkDependency({ ...ffmpegSpec, minVersion: "6.0.0" }, probe);
  assert.equal(outdated.ok, false);
  if (!outdated.ok) {
    assert.equal(outdated.exitCode, EXIT_MISSING_DEPENDENCY);
    assert.ok(outdated.reason.includes("5.1.0"));
    assert.ok(outdated.reason.includes("6.0.0"));
  }
});

test("negotiateCapability degrades gracefully with exactly one structured preferred_unavailable advisory", async () => {
  const probe = fakeProbe({
    "whisper-cli": { path: "/usr/local/bin/whisper-cli", version: "1.7.0" },
  });
  const negotiated = await negotiateCapability(
    [
      {
        id: "vibevoice",
        label: "VibeVoice",
        tradeOffIfSkipped: "loses speaker diarization and term-hint prompting",
        value: "vibevoice-engine",
        spec: {
          id: "vibevoice",
          binary: "vibevoice-python",
          mode: "preferred_graceful_degrade",
          installHint: 'uv pip install "transformers[torch]>=5.3"',
          purpose: "VibeVoice ASR",
        },
      },
      {
        id: "faster-whisper",
        label: "faster-whisper",
        tradeOffIfSkipped: "falls back to whisper.cpp",
        value: "faster-whisper-engine",
        spec: {
          id: "faster-whisper",
          binary: "faster-whisper-python",
          mode: "preferred_graceful_degrade",
          installHint: "uv pip install faster-whisper",
          purpose: "faster-whisper ASR",
        },
      },
      {
        id: "whisper.cpp",
        label: "whisper.cpp",
        tradeOffIfSkipped: "no local CPU fallback",
        value: "whisper-cpp-engine",
        spec: {
          id: "whisper.cpp",
          binary: "whisper-cli",
          mode: "preferred_graceful_degrade",
          installHint: "brew install whisper-cpp",
          purpose: "whisper.cpp ASR",
        },
      },
    ],
    probe,
  );

  assert.equal(negotiated.ok, true);
  if (negotiated.ok) {
    assert.equal(negotiated.chosen.id, "whisper.cpp");
    assert.ok(negotiated.advisory);
    assert.equal(negotiated.advisory.code, "preferred_unavailable");
    assert.equal(negotiated.advisory.preferred, "VibeVoice");
    assert.equal(negotiated.advisory.fallback, "whisper.cpp");
    assert.ok(negotiated.advisory.tradeOff.includes("diarization"));
    assert.ok(negotiated.advisory.installHint.includes("transformers[torch]"));
  }
});

test("opt_in_fail_fast dependency fails fast with exit 2 when probed", async () => {
  const probe = fakeProbe({});
  const result = await checkDependency(IMAGEMAGICK_DEP, probe);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.mode, "opt_in_fail_fast");
    assert.equal(result.exitCode, EXIT_MISSING_DEPENDENCY);
    assert.ok(result.installHint.includes("imagemagick"));
  }
});

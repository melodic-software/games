import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { planContactSheets } from "../core/contact-sheet-plan.ts";
import { createAcquiredEnvelope } from "../core/envelope.ts";
import { type AsrEngineId, defaultPolicy } from "../core/policy.ts";
import type { AsrEnginePort, BinaryProbePort } from "../core/ports.ts";
import { EXIT_MISSING_DEPENDENCY } from "../node/preflight.ts";
import { runProcess } from "../node/process-runner.ts";
import { type CliRuntime, runCli } from "./video-ingest.ts";

const FIXTURES_DIR = join(import.meta.dirname, "../node/fixtures");
const CLI_SCRIPT = join(import.meta.dirname, "video-ingest.ts");

function makeFakeRuntime(options: {
  readonly binaries: Readonly<Record<string, string>>;
  readonly availableAsr?: readonly AsrEngineId[];
}): {
  readonly runtime: CliRuntime;
  readonly out: () => string;
  readonly err: () => string;
  readonly probedBinaries: string[];
} {
  const stdoutBuf: string[] = [];
  const stderrBuf: string[] = [];
  const probedBinaries: string[] = [];
  const availableAsr = new Set<AsrEngineId>(options.availableAsr ?? []);

  const probePort: BinaryProbePort = {
    locate: async (binary) => {
      probedBinaries.push(binary);
      return options.binaries[binary];
    },
    runVersionCheck: async (binary) => {
      probedBinaries.push(binary);
      const resolvedPath = options.binaries[binary];
      return resolvedPath
        ? { found: true, resolvedPath, version: "1.0.0" }
        : { found: false, detail: `${binary} not found on PATH` };
    },
  };

  const makeAsr = (id: AsrEngineId, label: string, tradeOffIfSkipped: string): AsrEnginePort => ({
    id,
    label,
    binary: id,
    supportsTermHints: id === "vibevoice",
    installHint: `install ${id}`,
    tradeOffIfSkipped,
    probe: async () =>
      availableAsr.has(id)
        ? { found: true, resolvedPath: `/bin/${id}`, version: "1.0.0" }
        : { found: false, detail: `${label} unavailable` },
    transcribe: async () => ({
      model: `${id}-model`,
      language: "en",
      segments: [{ start: 0, end: 2.5, text: `transcribed by ${id}` }],
    }),
  });

  const runtime: CliRuntime = {
    policy: defaultPolicy(),
    probePort,
    mediaPort: {
      probeMetadata: async () => ({
        title: "Demo Video",
        channel: "Demo Channel",
        durationSec: 120,
      }),
      acquire: async (req) =>
        createAcquiredEnvelope({
          sourceUrl: req.url,
          sourceId: "demo123",
          acquiredAt: "2026-01-01T00:00:00.000Z",
          mediaKind: "av",
          transcriptSource: "auto_captions",
          mediaPath: join(req.outputDir, "demo123.mp4"),
          metadata: { title: "Demo Video", channel: "Demo Channel", durationSec: 120 },
        }),
    },
    framePort: {
      probeDuration: async () => 45,
      extractFrames: async (req) => ({
        framePaths: [join(req.outputDir, "frame-0001.png")],
        durationSec: 45,
      }),
      composeContactSheet: async (paths, outputPath, opts) =>
        planContactSheets(paths, outputPath, opts),
    },
    throttlePort: { withSlot: (task) => task() },
    asrAdapters: new Map<AsrEngineId, AsrEnginePort>([
      [
        "vibevoice",
        makeAsr("vibevoice", "VibeVoice", "loses speaker diarization and term-hint prompting"),
      ],
      ["faster-whisper", makeAsr("faster-whisper", "faster-whisper", "falls back to whisper.cpp")],
      ["whisper.cpp", makeAsr("whisper.cpp", "whisper.cpp", "no local fallback")],
    ]),
    stdout: (text) => {
      stdoutBuf.push(text);
    },
    stderr: (text) => {
      stderrBuf.push(text);
    },
  };

  return { runtime, out: () => stdoutBuf.join(""), err: () => stderrBuf.join(""), probedBinaries };
}

test("contract (a): missing required binary exits 2 fast with install hint", async () => {
  const { runtime, err } = makeFakeRuntime({
    binaries: { ffmpeg: "/usr/bin/ffmpeg", ffprobe: "/usr/bin/ffprobe" },
  });
  const code = await runCli(["preflight"], runtime);
  assert.equal(code, EXIT_MISSING_DEPENDENCY);
  assert.ok(err().includes("yt-dlp"));
  assert.ok(err().includes("Install:"));
});

test("contract (b): missing preferred ASR degrades gracefully with structured preferred_unavailable advisory", async () => {
  const { runtime, out } = makeFakeRuntime({
    binaries: {
      "yt-dlp": "/usr/bin/yt-dlp",
      ffmpeg: "/usr/bin/ffmpeg",
      ffprobe: "/usr/bin/ffprobe",
    },
    availableAsr: ["faster-whisper"],
  });
  const code = await runCli(["transcribe", "sample.wav", "--json"], runtime);
  assert.equal(code, 0);
  const parsed = JSON.parse(out()) as {
    readonly engine: string;
    readonly advisories: ReadonlyArray<{
      readonly code: string;
      readonly preferred: string;
      readonly fallback: string;
      readonly tradeOff: string;
      readonly installHint: string;
    }>;
  };
  assert.equal(parsed.engine, "faster-whisper");
  assert.equal(parsed.advisories.length, 1);
  assert.equal(parsed.advisories[0]?.code, "preferred_unavailable");
  assert.equal(parsed.advisories[0]?.preferred, "VibeVoice");
  assert.equal(parsed.advisories[0]?.fallback, "faster-whisper");
  assert.ok(parsed.advisories[0]?.tradeOff.includes("diarization"));
  assert.ok(parsed.advisories[0]?.installHint.includes("vibevoice"));
});

test("contract (c): missing opt-in ImageMagick only fails fast when frames --contact-sheet is requested", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "video-ingest-frames-cli-"));
  try {
    const withoutMagick = makeFakeRuntime({
      binaries: {
        "yt-dlp": "/usr/bin/yt-dlp",
        ffmpeg: "/usr/bin/ffmpeg",
        ffprobe: "/usr/bin/ffprobe",
      },
    });
    const plainCode = await runCli(
      ["frames", "clip.mp4", "--out", outDir, "--json"],
      withoutMagick.runtime,
    );
    assert.equal(plainCode, 0);
    assert.equal(withoutMagick.probedBinaries.includes("magick"), false);

    const sheetCode = await runCli(
      ["frames", "clip.mp4", "--out", outDir, "--contact-sheet"],
      withoutMagick.runtime,
    );
    assert.equal(sheetCode, EXIT_MISSING_DEPENDENCY);
    assert.ok(withoutMagick.err().includes("magick"));
    assert.ok(withoutMagick.err().includes("imagemagick"));
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test("integration: clean-captions cleans real fixture VTT and SRT files in vtt, text, and json formats", async () => {
  const { runtime, out } = makeFakeRuntime({ binaries: {} });
  const vttPath = join(FIXTURES_DIR, "rolling-captions.vtt");
  assert.equal(await runCli(["clean-captions", vttPath, "--format", "json"], runtime), 0);
  const vttJson = JSON.parse(out()) as {
    readonly outputCueCount: number;
    readonly transcript: string;
  };
  assert.equal(vttJson.outputCueCount, 3);
  assert.ok(vttJson.transcript.includes("Today & tomorrow we cover ports."));

  const srtRun = makeFakeRuntime({ binaries: {} });
  const srtPath = join(FIXTURES_DIR, "sample-captions.srt");
  assert.equal(await runCli(["clean-captions", srtPath, "--format", "text"], srtRun.runtime), 0);
  assert.ok(srtRun.out().includes('We test rolling phrase cleanup "live".'));
});

test("smoke: CLI --help executes as a real Node subprocess and displays zero dollar figures", async () => {
  const outcome = await runProcess({
    command: process.execPath,
    args: [CLI_SCRIPT, "--help"],
    timeoutMs: 10_000,
  });
  assert.equal(outcome.exitCode, 0);
  assert.ok(outcome.stdout.includes("preflight"));
  assert.ok(outcome.stdout.includes("clean-captions"));
  assert.equal(outcome.stdout.includes("$"), false);
});

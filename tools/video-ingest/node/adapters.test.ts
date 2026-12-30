import assert from "node:assert/strict";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { defaultPolicy } from "../core/policy.ts";
import type { ProcessOutcome, ProcessRunnerPort, ProcessSpec } from "../core/ports.ts";
import { createDefaultAsrAdapters } from "./asr-adapters.ts";
import { createFrameAdapter } from "./frame-adapter.ts";
import { createThrottleLock } from "./throttle-lock.ts";
import {
  buildAcquireArgs,
  classifyYtDlpFailure,
  createYtDlpAdapter,
  validateSourceUrl,
} from "./yt-dlp-adapter.ts";

function recordingRunner(
  handler: (spec: ProcessSpec) => Promise<ProcessOutcome> | ProcessOutcome,
): {
  readonly runner: ProcessRunnerPort;
  readonly calls: ProcessSpec[];
} {
  const calls: ProcessSpec[] = [];
  return {
    calls,
    runner: {
      async run(spec) {
        calls.push(spec);
        return handler(spec);
      },
    },
  };
}

test("throttle lock serializes concurrent slots, wakes on release, and reclaims stale locks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "video-ingest-lock-test-"));
  try {
    const policy = {
      ...defaultPolicy().concurrency,
      maxAcquireSlots: 1,
      lockStaleMs: 500,
      lockBackoffBaseMs: 20,
      lockBackoffMaxMs: 100,
      lockTimeoutMs: 3000,
    };
    const lock = createThrottleLock({ lockDir: dir, policy });

    const events: string[] = [];
    const first = lock.withSlot(async () => {
      events.push("first-start");
      await new Promise((r) => setTimeout(r, 80));
      events.push("first-end");
      return "one";
    });
    await new Promise((r) => setTimeout(r, 15));
    const second = lock.withSlot(async () => {
      events.push("second-start");
      return "two";
    });
    assert.deepEqual(await Promise.all([first, second]), ["one", "two"]);
    assert.deepEqual(events, ["first-start", "first-end", "second-start"]);

    const staleLock = join(dir, "slot-0.lock");
    await writeFile(staleLock, '{"pid":999999}\n', "utf8");
    const past = new Date(Date.now() - 5_000);
    await utimes(staleLock, past, past);
    const reclaimed = await lock.withSlot(async () => "reclaimed");
    assert.equal(reclaimed, "reclaimed");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("yt-dlp adapter validates URLs, builds safe argv with -- separator, and creates typed envelopes", async () => {
  assert.throws(() => validateSourceUrl("--exec=rm"), /starting with "-"/);
  assert.throws(() => validateSourceUrl("file:///etc/passwd"), /Unsupported URL scheme/);

  const args = buildAcquireArgs({
    url: "https://example.invalid/watch?v=abc",
    outputDir: "/tmp/out",
    audioOnly: true,
  });
  assert.equal(args.at(-2), "--");
  assert.equal(args.at(-1), "https://example.invalid/watch?v=abc");
  assert.equal(classifyYtDlpFailure("HTTP Error 429: Too Many Requests").errorCode, "rate_limited");
  assert.equal(classifyYtDlpFailure("ERROR: Video unavailable").errorCode, "unavailable");

  const outDir = await mkdtemp(join(tmpdir(), "video-ingest-ytdlp-"));
  try {
    const { runner, calls } = recordingRunner(async (spec) => {
      if (spec.args.includes("--dump-single-json")) {
        return {
          exitCode: 0,
          stdout: JSON.stringify({ id: "demo1", title: "Title", channel: "Chan", duration: 90 }),
          stderr: "",
          timedOut: false,
          missingBinary: false,
        };
      }
      await writeFile(
        join(outDir, "demo1.en.vtt"),
        "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi\n",
        "utf8",
      );
      return { exitCode: 0, stdout: "", stderr: "", timedOut: false, missingBinary: false };
    });
    const adapter = createYtDlpAdapter(runner);
    const envelope = await adapter.acquire({
      url: "https://example.invalid/watch?v=demo1",
      outputDir: outDir,
      captionsOnly: true,
    });
    assert.equal(calls.length, 2);
    assert.equal(envelope.status, "acquired");
    if (envelope.status === "acquired") {
      assert.equal(envelope.sourceId, "demo1");
      assert.equal(envelope.mediaKind, "captions");
      assert.ok(envelope.captionPath?.endsWith("demo1.en.vtt"));
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test("ASR adapters and frame adapter invoke external CLIs cleanly via ProcessRunnerPort", async () => {
  const dir = await mkdtemp(join(tmpdir(), "video-ingest-adapters-"));
  try {
    const mediaPath = join(dir, "clip.wav");
    await writeFile(
      `${mediaPath}.whisper.json`,
      JSON.stringify({
        transcription: [{ offsets: { from: 500, to: 1500 }, text: "Hello from whisper.cpp" }],
      }),
      "utf8",
    );

    const { runner } = recordingRunner(async (spec) => {
      if (spec.command === "whisper-cli") {
        return { exitCode: 0, stdout: "", stderr: "", timedOut: false, missingBinary: false };
      }
      if (spec.command === "ffprobe") {
        return { exitCode: 0, stdout: "42.5\n", stderr: "", timedOut: false, missingBinary: false };
      }
      if (spec.command === "ffmpeg") {
        const pattern = spec.args.at(-1);
        assert.ok(pattern);
        await writeFile(join(dirname(pattern), "frame-0001.png"), "png", "utf8");
        return { exitCode: 0, stdout: "", stderr: "", timedOut: false, missingBinary: false };
      }
      if (spec.command === "magick") {
        return { exitCode: 0, stdout: "", stderr: "", timedOut: false, missingBinary: false };
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          model: "microsoft/VibeVoice-ASR-HF",
          language: null,
          segments: [{ start: 0, end: 2, text: "Hello", speaker: 0 }],
        }),
        stderr: "",
        timedOut: false,
        missingBinary: false,
      };
    });

    const adapters = createDefaultAsrAdapters(runner, defaultPolicy().asr);
    const vv = await adapters.get("vibevoice")?.transcribe({ mediaPath, terms: ["Vulkan"] });
    assert.equal(vv?.segments[0]?.speaker, 0);

    const wcpp = await adapters.get("whisper.cpp")?.transcribe({ mediaPath });
    assert.equal(wcpp?.segments[0]?.text, "Hello from whisper.cpp");
    assert.equal(wcpp?.segments[0]?.start, 0.5);

    const frames = createFrameAdapter(runner);
    const extracted = await frames.extractFrames({
      videoPath: "in.mp4",
      outputDir: dir,
      maxFrames: 4,
      sceneThreshold: 0.3,
    });
    assert.equal(extracted.durationSec, 42.5);
    assert.equal(extracted.framePaths.length, 1);

    const plan = await frames.composeContactSheet(extracted.framePaths, join(dir, "sheet.jpg"), {
      tile: "2x2",
    });
    assert.equal(plan.pages.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("yt-dlp adapter restricts collected artifacts to requested sourceId and language", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "video-ingest-ytdlp-isolate-"));
  try {
    await writeFile(join(outDir, "aaa.mp4"), "other-video", "utf8");
    await writeFile(join(outDir, "aaa.en.vtt"), "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nOther\n");

    const { runner } = recordingRunner(async (spec) => {
      if (spec.args.includes("--dump-single-json")) {
        return {
          exitCode: 0,
          stdout: JSON.stringify({ id: "zzz", title: "Target", channel: "Chan", duration: 10 }),
          stderr: "",
          timedOut: false,
          missingBinary: false,
        };
      }
      if (!spec.args.includes("--skip-download")) {
        await writeFile(join(outDir, "zzz.mp4"), "target-video", "utf8");
        await writeFile(join(outDir, "zzz.fr.vtt"), "WEBVTT\n");
        await writeFile(join(outDir, "zzz.en.vtt"), "WEBVTT\n");
      }
      return { exitCode: 0, stdout: "", stderr: "", timedOut: false, missingBinary: false };
    });

    const adapter = createYtDlpAdapter(runner);
    const missingCaps = await adapter.acquire({
      url: "https://example.invalid/watch?v=zzz",
      outputDir: outDir,
      captionsOnly: true,
      language: "en",
    });
    assert.equal(missingCaps.status, "failed");

    const acquired = await adapter.acquire({
      url: "https://example.invalid/watch?v=zzz",
      outputDir: outDir,
      language: "en",
    });
    assert.equal(acquired.status, "acquired");
    if (acquired.status === "acquired") {
      assert.ok(acquired.mediaPath?.endsWith("zzz.mp4"));
      assert.ok(acquired.captionPath?.endsWith("zzz.en.vtt"));
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test("frame adapter ignores unrelated pre-existing PNG files in output directory", async () => {
  const dir = await mkdtemp(join(tmpdir(), "video-ingest-frames-isolate-"));
  try {
    await writeFile(join(dir, "unrelated-existing.png"), "old-png", "utf8");
    const { runner } = recordingRunner(async (spec) => {
      if (spec.command === "ffprobe") {
        return { exitCode: 0, stdout: "12.0\n", stderr: "", timedOut: false, missingBinary: false };
      }
      return { exitCode: 0, stdout: "", stderr: "", timedOut: false, missingBinary: false };
    });
    const frames = createFrameAdapter(runner);
    const extracted = await frames.extractFrames({
      videoPath: "in.mp4",
      outputDir: dir,
      maxFrames: 4,
      sceneThreshold: 0.3,
    });
    assert.deepEqual(extracted.framePaths, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import type { AsrEngineId } from "../core/policy.ts";
import { selectAsrEngine } from "./asr-adapters.ts";
import { type CliRuntime, emit, reportMissing, requireDeps } from "./cli-queries.ts";
import { checkDependency, EXIT_MISSING_DEPENDENCY, IMAGEMAGICK_DEP } from "./preflight.ts";

export async function handleAcquire(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: {
      out: { type: "string" },
      "audio-only": { type: "boolean", default: false },
      "captions-only": { type: "boolean", default: false },
      lang: { type: "string", default: "en" },
      json: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: true,
  });
  const url = positionals[0];
  if (!url || !values.out) {
    rt.stderr("acquire requires <url> and --out <dir>\n");
    return 2;
  }
  if (!(await requireDeps(["yt-dlp"], values.json, rt))) {
    return EXIT_MISSING_DEPENDENCY;
  }
  const outputDir = resolve(values.out);
  const envelope = await rt.throttlePort.withSlot(() =>
    rt.mediaPort.acquire({
      url,
      outputDir,
      audioOnly: values["audio-only"],
      captionsOnly: values["captions-only"],
      language: values.lang,
    }),
  );
  await mkdir(outputDir, { recursive: true });
  await writeFile(
    join(outputDir, "envelope.json"),
    `${JSON.stringify(envelope, null, 2)}\n`,
    "utf8",
  );
  emit(rt, values.json, envelope, `${envelope.status}: ${envelope.sourceId}\n`);
  return envelope.status === "failed" ? 1 : 0;
}

export async function handleTranscribe(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: {
      out: { type: "string" },
      terms: { type: "string" },
      engine: { type: "string" },
      json: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: true,
  });
  const mediaPath = positionals[0];
  if (!mediaPath) {
    rt.stderr("transcribe requires a <media-file> path\n");
    return 2;
  }
  const order: readonly AsrEngineId[] = values.engine
    ? [values.engine as AsrEngineId]
    : rt.policy.asr.preferenceOrder;
  const negotiated = await selectAsrEngine(order, rt.asrAdapters, rt.probePort);
  if (!negotiated.ok) {
    if (values.json) {
      emit(
        rt,
        true,
        {
          ok: false,
          exitCode: EXIT_MISSING_DEPENDENCY,
          message: negotiated.message,
          checks: negotiated.checks,
        },
        "",
      );
    } else {
      rt.stderr(`${negotiated.message}\n`);
    }
    return EXIT_MISSING_DEPENDENCY;
  }
  const terms = values.terms
    ? values.terms
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
  const transcript = await negotiated.chosen.value.transcribe({ mediaPath, terms });
  const payload = {
    engine: negotiated.chosen.id,
    advisories: negotiated.advisory ? [negotiated.advisory] : [],
    transcript,
  };
  if (values.out) {
    await writeFile(resolve(values.out), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }
  if (!values.json && negotiated.advisory) {
    const a = negotiated.advisory;
    rt.stderr(
      `advisory [${a.code}]: ${a.preferred} unavailable; fell back to ${a.fallback} (${a.tradeOff}). Install: ${a.installHint}\n`,
    );
  }
  emit(
    rt,
    values.json,
    payload,
    `transcribed ${transcript.segments.length} segments with ${negotiated.chosen.label}\n`,
  );
  return 0;
}

export async function handleFrames(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: {
      out: { type: "string" },
      "max-frames": { type: "string" },
      "scene-threshold": { type: "string" },
      "contact-sheet": { type: "boolean", default: false },
      tile: { type: "string" },
      json: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: true,
  });
  const videoPath = positionals[0];
  if (!videoPath || !values.out) {
    rt.stderr("frames requires <video-file> and --out <dir>\n");
    return 2;
  }
  if (!(await requireDeps(["ffmpeg", "ffprobe"], values.json, rt))) {
    return EXIT_MISSING_DEPENDENCY;
  }
  if (values["contact-sheet"]) {
    const check = await checkDependency(IMAGEMAGICK_DEP, rt.probePort);
    if (!check.ok) {
      return reportMissing([check], values.json, rt);
    }
  }
  const outputDir = resolve(values.out);
  const extracted = await rt.framePort.extractFrames({
    videoPath,
    outputDir,
    maxFrames: values["max-frames"]
      ? Number.parseInt(values["max-frames"], 10)
      : rt.policy.frames.maxFrames,
    sceneThreshold: values["scene-threshold"]
      ? Number.parseFloat(values["scene-threshold"])
      : rt.policy.frames.sceneThreshold,
  });
  const contactSheet = values["contact-sheet"]
    ? await rt.framePort.composeContactSheet(
        extracted.framePaths,
        join(outputDir, "contact-sheet.jpg"),
        {
          tile: values.tile ?? rt.policy.frames.contactSheetTile,
          canvasWidth: rt.policy.frames.canvasWidth,
          canvasHeight: rt.policy.frames.canvasHeight,
          cellPadding: rt.policy.frames.cellPadding,
        },
      )
    : undefined;
  const result = {
    durationSec: extracted.durationSec,
    frameCount: extracted.framePaths.length,
    framePaths: extracted.framePaths,
    ...(contactSheet ? { contactSheet } : {}),
  };
  emit(rt, values.json, result, `extracted ${result.frameCount} frame(s) from ${videoPath}\n`);
  return 0;
}

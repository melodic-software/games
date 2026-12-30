import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { TranscriptDocument, TranscriptSegment } from "../core/envelope.ts";
import type { AsrEngineId, AsrPolicy } from "../core/policy.ts";
import type {
  AsrEnginePort,
  BinaryProbePort,
  ProcessRunnerPort,
  TranscribeRequest,
} from "../core/ports.ts";
import {
  type CapabilityCandidate,
  type CapabilityNegotiation,
  negotiateCapability,
} from "./preflight.ts";

const VIBEVOICE_SCRIPT = join(import.meta.dirname, "..", "engines", "vibevoice_transcribe.py");
const TRANSCRIBE_TIMEOUT_MS = 1_800_000;
const FASTER_WHISPER_CODE = [
  "import json, sys",
  "from faster_whisper import WhisperModel",
  "model = WhisperModel(sys.argv[2], device='auto')",
  "segs, meta = model.transcribe(sys.argv[1])",
  "out = {'model': sys.argv[2], 'language': meta.language, 'segments': [{'start': s.start, 'end': s.end, 'text': s.text.strip()} for s in segs if s.text.strip()]}",
  "json.dump(out, sys.stdout)",
].join("\n");

function parseTranscriptJson(raw: string, label: string): TranscriptDocument {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (typeof parsed.model !== "string" || !Array.isArray(parsed.segments)) {
    throw new Error(`${label} returned malformed transcript JSON`);
  }
  const segments: TranscriptSegment[] = [];
  for (const item of parsed.segments as Record<string, unknown>[]) {
    if (typeof item.text !== "string" || item.text.trim().length === 0) {
      continue;
    }
    const speaker = typeof item.speaker === "number" ? item.speaker : undefined;
    segments.push({
      start: Number(item.start ?? 0),
      end: Number(item.end ?? 0),
      text: item.text.trim(),
      ...(speaker === undefined ? {} : { speaker }),
    });
  }
  return {
    model: parsed.model,
    language: typeof parsed.language === "string" ? parsed.language : null,
    segments,
  };
}

export function createVibeVoiceAdapter(
  runner: ProcessRunnerPort,
  pythonBinary = "python3",
): AsrEnginePort {
  return {
    id: "vibevoice",
    label: "VibeVoice",
    binary: pythonBinary,
    supportsTermHints: true,
    installHint: 'uv pip install "transformers[torch]>=5.3" (requires 24GB CUDA GPU + ffmpeg)',
    tradeOffIfSkipped: "loses speaker diarization and domain term-hint prompting",
    probe: (probePort) => probePort.runVersionCheck(pythonBinary, [VIBEVOICE_SCRIPT, "--probe"]),
    async transcribe(request: TranscribeRequest): Promise<TranscriptDocument> {
      const args = [VIBEVOICE_SCRIPT, "--media", request.mediaPath];
      if (request.terms && request.terms.length > 0) {
        args.push(`--terms=${request.terms.join(", ")}`);
      }
      if (request.windowSeconds !== undefined) {
        args.push("--window-seconds", String(request.windowSeconds));
      }
      const out = await runner.run({
        command: pythonBinary,
        args,
        timeoutMs: TRANSCRIBE_TIMEOUT_MS,
      });
      if (out.exitCode !== 0) {
        throw new Error(out.stderr.trim() || `VibeVoice exited with code ${out.exitCode}`);
      }
      return parseTranscriptJson(out.stdout, "VibeVoice");
    },
  };
}

export function createFasterWhisperAdapter(
  runner: ProcessRunnerPort,
  modelName: string,
  pythonBinary = "python3",
): AsrEnginePort {
  return {
    id: "faster-whisper",
    label: "faster-whisper",
    binary: pythonBinary,
    supportsTermHints: false,
    installHint: "uv pip install faster-whisper",
    tradeOffIfSkipped: "falls back to whisper.cpp with smaller default model",
    probe: (probePort) =>
      probePort.runVersionCheck(pythonBinary, [
        "-c",
        "import faster_whisper; print(faster_whisper.__version__)",
      ]),
    async transcribe(request: TranscribeRequest): Promise<TranscriptDocument> {
      const out = await runner.run({
        command: pythonBinary,
        args: ["-c", FASTER_WHISPER_CODE, request.mediaPath, modelName],
        timeoutMs: TRANSCRIBE_TIMEOUT_MS,
      });
      if (out.exitCode !== 0) {
        throw new Error(out.stderr.trim() || `faster-whisper exited with code ${out.exitCode}`);
      }
      return parseTranscriptJson(out.stdout, "faster-whisper");
    },
  };
}

export function createWhisperCppAdapter(
  runner: ProcessRunnerPort,
  modelPath: string,
  binary = "whisper-cli",
): AsrEnginePort {
  return {
    id: "whisper.cpp",
    label: "whisper.cpp",
    binary,
    supportsTermHints: false,
    installHint: "brew install whisper-cpp  (or build whisper-cli from ggml-org/whisper.cpp)",
    tradeOffIfSkipped: "no local CPU fallback ASR available",
    probe: (probePort) => probePort.runVersionCheck(binary, ["--help"], /(whisper)/i),
    async transcribe(request: TranscribeRequest): Promise<TranscriptDocument> {
      const prefix = `${request.mediaPath}.whisper`;
      const out = await runner.run({
        command: binary,
        args: ["-m", modelPath, "-f", request.mediaPath, "-oj", "-of", prefix],
        timeoutMs: TRANSCRIBE_TIMEOUT_MS,
      });
      if (out.exitCode !== 0) {
        throw new Error(out.stderr.trim() || `whisper-cli exited with code ${out.exitCode}`);
      }
      const raw = JSON.parse(await readFile(`${prefix}.json`, "utf8")) as {
        readonly transcription?: ReadonlyArray<{
          readonly offsets?: { readonly from?: number; readonly to?: number };
          readonly text?: string;
        }>;
      };
      const segments: TranscriptSegment[] = (raw.transcription ?? [])
        .filter((e) => typeof e.text === "string" && e.text.trim().length > 0)
        .map((e) => ({
          start: (e.offsets?.from ?? 0) / 1000,
          end: (e.offsets?.to ?? 0) / 1000,
          text: (e.text ?? "").trim(),
        }));
      return { model: modelPath, language: null, segments };
    },
  };
}

export const createDefaultAsrAdapters = (
  runner: ProcessRunnerPort,
  policy: AsrPolicy,
  pythonBinary = "python3",
): ReadonlyMap<AsrEngineId, AsrEnginePort> =>
  new Map<AsrEngineId, AsrEnginePort>([
    ["vibevoice", createVibeVoiceAdapter(runner, pythonBinary)],
    ["faster-whisper", createFasterWhisperAdapter(runner, policy.fasterWhisperModel, pythonBinary)],
    ["whisper.cpp", createWhisperCppAdapter(runner, policy.whisperModel)],
  ]);

export async function selectAsrEngine(
  preferenceOrder: readonly AsrEngineId[],
  adapters: ReadonlyMap<AsrEngineId, AsrEnginePort>,
  probePort: BinaryProbePort,
): Promise<CapabilityNegotiation<AsrEnginePort>> {
  const candidates: CapabilityCandidate<AsrEnginePort>[] = [];
  for (const id of preferenceOrder) {
    const adapter = adapters.get(id);
    if (adapter) {
      candidates.push({
        id: adapter.id,
        label: adapter.label,
        tradeOffIfSkipped: adapter.tradeOffIfSkipped,
        value: adapter,
        spec: {
          id: adapter.id,
          binary: adapter.binary,
          mode: "preferred_graceful_degrade",
          installHint: adapter.installHint,
          purpose: `${adapter.label} local ASR transcription`,
          customProbe: (port) => adapter.probe(port),
        },
      });
    }
  }
  return negotiateCapability(candidates, probePort);
}

import rawDefaults from "./defaults.json" with { type: "json" };

export const ASR_ENGINE_IDS = ["vibevoice", "faster-whisper", "whisper.cpp"] as const;
export type AsrEngineId = (typeof ASR_ENGINE_IDS)[number];

export interface IngestPolicy {
  readonly format: "policy";
  readonly version: 1;
  readonly concurrency: {
    readonly maxAcquireSlots: number;
    readonly lockStaleMs: number;
    readonly lockBackoffBaseMs: number;
    readonly lockBackoffMaxMs: number;
    readonly lockTimeoutMs: number;
  };
  readonly retry: {
    readonly maxAttempts: number;
    readonly baseDelayMs: number;
    readonly maxDelayMs: number;
  };
  readonly queue: { readonly staleDays: number };
  readonly asr: {
    readonly preferenceOrder: readonly AsrEngineId[];
    readonly whisperModel: string;
    readonly fasterWhisperModel: string;
    readonly fasterWhisperBatchSize: number;
  };
  readonly frames: {
    readonly maxFrames: number;
    readonly sceneThreshold: number;
    readonly contactSheetTile: string;
    readonly canvasWidth: number;
    readonly canvasHeight: number;
    readonly cellPadding: number;
  };
}
export type ConcurrencyPolicy = IngestPolicy["concurrency"];
export type AsrPolicy = IngestPolicy["asr"];

const TILE_RE = /^[1-9][0-9]*x[1-9][0-9]*$/;
const VALID_ENGINES = new Set<string>(ASR_ENGINE_IDS);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const sec = (raw: Record<string, unknown>, k: string): Record<string, unknown> =>
  isObj(raw[k]) ? raw[k] : {};

function intIn(v: unknown, fb: number, min: number, max: number, name: string): number {
  const n = v === undefined ? fb : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be an integer in [${min}, ${max}]`);
  }
  return n;
}

function nonEmpty(v: unknown, fb: string, name: string): string {
  const s = v === undefined ? fb : v;
  if (typeof s !== "string" || s.trim().length === 0) {
    throw new Error(`${name} must be a non-empty string`);
  }
  return s.trim();
}

function parseOrder(v: unknown, fb: readonly AsrEngineId[]): readonly AsrEngineId[] {
  if (v === undefined) {
    return fb;
  }
  if (!Array.isArray(v) || v.length === 0) {
    throw new Error("asr.preferenceOrder must be a non-empty array");
  }
  const seen = new Set<AsrEngineId>();
  for (const item of v) {
    if (typeof item !== "string" || !VALID_ENGINES.has(item) || seen.has(item as AsrEngineId)) {
      throw new Error(`invalid or duplicate ASR engine "${String(item)}"`);
    }
    seen.add(item as AsrEngineId);
  }
  return [...seen];
}

export const defaultPolicy = (): IngestPolicy => parsePolicy(rawDefaults);

export function parsePolicy(raw: unknown): IngestPolicy {
  if (!isObj(raw)) {
    throw new Error("policy must be a JSON object");
  }
  const b = rawDefaults as IngestPolicy;
  const [c, r, q, a, f] = [
    sec(raw, "concurrency"),
    sec(raw, "retry"),
    sec(raw, "queue"),
    sec(raw, "asr"),
    sec(raw, "frames"),
  ];
  const sceneThreshold = f.sceneThreshold ?? b.frames.sceneThreshold;
  if (
    typeof sceneThreshold !== "number" ||
    !Number.isFinite(sceneThreshold) ||
    sceneThreshold <= 0 ||
    sceneThreshold > 1
  ) {
    throw new Error("frames.sceneThreshold must be in (0, 1]");
  }
  const contactSheetTile = nonEmpty(
    f.contactSheetTile,
    b.frames.contactSheetTile,
    "contactSheetTile",
  );
  if (!TILE_RE.test(contactSheetTile)) {
    throw new Error(`frames.contactSheetTile must match WxH, got "${contactSheetTile}"`);
  }
  return {
    format: "policy",
    version: 1,
    concurrency: {
      maxAcquireSlots: intIn(
        c.maxAcquireSlots,
        b.concurrency.maxAcquireSlots,
        1,
        3,
        "maxAcquireSlots",
      ),
      lockStaleMs: intIn(c.lockStaleMs, b.concurrency.lockStaleMs, 1000, 86_400_000, "lockStaleMs"),
      lockBackoffBaseMs: intIn(
        c.lockBackoffBaseMs,
        b.concurrency.lockBackoffBaseMs,
        10,
        60_000,
        "lockBackoffBaseMs",
      ),
      lockBackoffMaxMs: intIn(
        c.lockBackoffMaxMs,
        b.concurrency.lockBackoffMaxMs,
        10,
        60_000,
        "lockBackoffMaxMs",
      ),
      lockTimeoutMs: intIn(
        c.lockTimeoutMs,
        b.concurrency.lockTimeoutMs,
        100,
        3_600_000,
        "lockTimeoutMs",
      ),
    },
    retry: {
      maxAttempts: intIn(r.maxAttempts, b.retry.maxAttempts, 1, 10, "maxAttempts"),
      baseDelayMs: intIn(r.baseDelayMs, b.retry.baseDelayMs, 10, 60_000, "baseDelayMs"),
      maxDelayMs: intIn(r.maxDelayMs, b.retry.maxDelayMs, 10, 300_000, "maxDelayMs"),
    },
    queue: { staleDays: intIn(q.staleDays, b.queue.staleDays, 1, 90, "staleDays") },
    asr: {
      preferenceOrder: parseOrder(a.preferenceOrder, b.asr.preferenceOrder),
      whisperModel: nonEmpty(a.whisperModel, b.asr.whisperModel, "whisperModel"),
      fasterWhisperModel: nonEmpty(
        a.fasterWhisperModel,
        b.asr.fasterWhisperModel,
        "fasterWhisperModel",
      ),
      fasterWhisperBatchSize: intIn(
        a.fasterWhisperBatchSize,
        b.asr.fasterWhisperBatchSize,
        1,
        64,
        "fasterWhisperBatchSize",
      ),
    },
    frames: {
      maxFrames: intIn(f.maxFrames, b.frames.maxFrames, 1, 500, "maxFrames"),
      sceneThreshold,
      contactSheetTile,
      canvasWidth: intIn(f.canvasWidth, b.frames.canvasWidth, 160, 7680, "canvasWidth"),
      canvasHeight: intIn(f.canvasHeight, b.frames.canvasHeight, 90, 4320, "canvasHeight"),
      cellPadding: intIn(f.cellPadding, b.frames.cellPadding, 0, 64, "cellPadding"),
    },
  };
}

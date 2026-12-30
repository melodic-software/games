export interface CapabilityAdvisory {
  readonly code: "preferred_unavailable";
  readonly preferred: string;
  readonly fallback: string;
  readonly tradeOff: string;
  readonly installHint: string;
  readonly reason: string;
}
export interface VideoMetadata {
  readonly title: string;
  readonly channel: string;
  readonly durationSec: number;
  readonly uploadDate?: string;
  readonly isLive?: boolean;
}
export interface TranscriptSegment {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly speaker?: number;
}
export interface TranscriptDocument {
  readonly model: string;
  readonly language: string | null;
  readonly segments: readonly TranscriptSegment[];
}
export type MediaKind = "av" | "audio" | "captions";
export type TranscriptSource = "manual_captions" | "auto_captions" | "asr" | "none";
export type AcquisitionErrorCode =
  "missing_dependency" | "unavailable" | "rate_limited" | "invalid_url" | "execution_failed";

interface EnvelopeHeader {
  readonly format: "envelope";
  readonly version: 1;
  readonly sourceUrl: string;
  readonly sourceId: string;
  readonly acquiredAt: string;
  readonly advisories: readonly CapabilityAdvisory[];
}
export interface AcquiredEnvelope extends EnvelopeHeader {
  readonly status: "acquired";
  readonly mediaKind: MediaKind;
  readonly transcriptSource: TranscriptSource;
  readonly metadata: VideoMetadata;
  readonly mediaPath?: string;
  readonly captionPath?: string;
  readonly transcript?: TranscriptDocument;
}
export interface CaptionsPendingEnvelope extends EnvelopeHeader {
  readonly status: "captions_pending";
  readonly nextCheckAt: string;
  readonly deadlineAt: string;
  readonly reason: string;
}
export interface DegradedEnvelope extends EnvelopeHeader {
  readonly status: "degraded";
  readonly reason: string;
  readonly fallbackUsed: string;
  readonly mediaPath?: string;
  readonly captionPath?: string;
  readonly metadata?: VideoMetadata;
}
export interface FailedEnvelope extends EnvelopeHeader {
  readonly status: "failed";
  readonly errorCode: AcquisitionErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}
export type AcquisitionEnvelope =
  AcquiredEnvelope | CaptionsPendingEnvelope | DegradedEnvelope | FailedEnvelope;
export type EnvelopeValidation =
  | { readonly ok: true; readonly value: AcquisitionEnvelope }
  | { readonly ok: false; readonly errors: readonly string[] };

const MEDIA_KINDS = new Set(["av", "audio", "captions"]);
const TRANSCRIPT_SOURCES = new Set(["manual_captions", "auto_captions", "asr", "none"]);
const ERROR_CODES = new Set([
  "missing_dependency",
  "unavailable",
  "rate_limited",
  "invalid_url",
  "execution_failed",
]);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function requireStrings(
  rec: Record<string, unknown>,
  fields: readonly string[],
  prefix: string,
  errors: string[],
): void {
  for (const field of fields) {
    if (!nonEmpty(rec[field])) {
      errors.push(`${prefix}${field} must be a non-empty string`);
    }
  }
}

function checkMetadata(raw: unknown, errors: string[]): void {
  if (!isRec(raw)) {
    errors.push("metadata must be an object");
    return;
  }
  if (typeof raw.title !== "string" || typeof raw.channel !== "string") {
    errors.push("metadata.title and metadata.channel must be strings");
  }
  if (
    typeof raw.durationSec !== "number" ||
    !Number.isFinite(raw.durationSec) ||
    raw.durationSec < 0
  ) {
    errors.push("metadata.durationSec must be a non-negative number");
  }
}

function checkAdvisories(raw: unknown, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push("advisories must be an array");
    return;
  }
  for (const [i, entry] of raw.entries()) {
    if (isRec(entry) && entry.code === "preferred_unavailable") {
      requireStrings(
        entry,
        ["preferred", "fallback", "tradeOff", "installHint", "reason"],
        `advisories[${i}].`,
        errors,
      );
    } else {
      errors.push(`advisories[${i}] has invalid code`);
    }
  }
}

function checkAcquiredFields(raw: Record<string, unknown>, errors: string[]): void {
  if (typeof raw.mediaKind !== "string" || !MEDIA_KINDS.has(raw.mediaKind)) {
    errors.push("acquired.mediaKind is invalid");
  }
  if (typeof raw.transcriptSource !== "string" || !TRANSCRIPT_SOURCES.has(raw.transcriptSource)) {
    errors.push("acquired.transcriptSource is invalid");
  }
  if (!nonEmpty(raw.mediaPath) && !nonEmpty(raw.captionPath)) {
    errors.push("acquired envelope requires mediaPath or captionPath");
  }
  checkMetadata(raw.metadata, errors);
}

function checkFailedFields(raw: Record<string, unknown>, errors: string[]): void {
  if (typeof raw.errorCode !== "string" || !ERROR_CODES.has(raw.errorCode)) {
    errors.push("failed.errorCode is invalid");
  }
  requireStrings(raw, ["message"], "failed.", errors);
  if (typeof raw.retryable !== "boolean") {
    errors.push("failed.retryable must be a boolean");
  }
}

function checkStatusFields(raw: Record<string, unknown>, errors: string[]): void {
  switch (raw.status) {
    case "acquired":
      checkAcquiredFields(raw, errors);
      break;
    case "captions_pending":
      requireStrings(raw, ["nextCheckAt", "deadlineAt", "reason"], "captions_pending.", errors);
      break;
    case "degraded":
      requireStrings(raw, ["reason", "fallbackUsed"], "degraded.", errors);
      if (raw.metadata !== undefined) {
        checkMetadata(raw.metadata, errors);
      }
      break;
    case "failed":
      checkFailedFields(raw, errors);
      break;
    default:
      errors.push("status must be acquired, captions_pending, degraded, or failed");
  }
}

export function validateEnvelope(raw: unknown): EnvelopeValidation {
  if (!isRec(raw)) {
    return { ok: false, errors: ["envelope must be a JSON object"] };
  }
  const errors: string[] = [];
  if (raw.format !== "envelope") {
    errors.push('format must be "envelope"');
  }
  if (raw.version !== 1) {
    errors.push("version must be 1");
  }
  requireStrings(raw, ["sourceUrl", "sourceId", "acquiredAt"], "", errors);
  checkAdvisories(raw.advisories, errors);
  checkStatusFields(raw, errors);
  return errors.length === 0
    ? { ok: true, value: raw as unknown as AcquisitionEnvelope }
    : { ok: false, errors };
}

export function createAcquiredEnvelope(
  fields: Omit<AcquiredEnvelope, "format" | "version" | "status" | "advisories"> & {
    readonly advisories?: readonly CapabilityAdvisory[];
  },
): AcquiredEnvelope {
  if (!fields.mediaPath && !fields.captionPath) {
    throw new Error("AcquiredEnvelope requires mediaPath or captionPath");
  }
  return {
    format: "envelope",
    version: 1,
    status: "acquired",
    advisories: fields.advisories ?? [],
    ...fields,
  };
}

export const createFailedEnvelope = (
  fields: Omit<FailedEnvelope, "format" | "version" | "status" | "advisories"> & {
    readonly advisories?: readonly CapabilityAdvisory[];
  },
): FailedEnvelope => ({
  format: "envelope",
  version: 1,
  status: "failed",
  advisories: fields.advisories ?? [],
  ...fields,
});

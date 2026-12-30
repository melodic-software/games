import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

import {
  type AcquisitionEnvelope,
  type AcquisitionErrorCode,
  createAcquiredEnvelope,
  createFailedEnvelope,
  type MediaKind,
  type VideoMetadata,
} from "../core/envelope.ts";
import type { AcquireRequest, MediaAcquirePort, ProcessRunnerPort } from "../core/ports.ts";

const MEDIA_EXTS = new Set([".mp4", ".mkv", ".webm", ".m4a", ".opus", ".mp3", ".wav"]);
const CAPTION_EXTS = new Set([".vtt", ".srt"]);
const PROBE_TIMEOUT_MS = 30_000;
const ACQUIRE_TIMEOUT_MS = 300_000;

export function validateSourceUrl(rawUrl: string): URL {
  if (rawUrl.startsWith("-")) {
    throw new Error(`Refusing URL starting with "-": "${rawUrl}"`);
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported URL scheme "${parsed.protocol}" (expected http or https)`);
  }
  return parsed;
}

export function buildProbeArgs(url: string): readonly string[] {
  validateSourceUrl(url);
  return ["--no-playlist", "--dump-single-json", "--skip-download", "--no-warnings", "--", url];
}

export function buildAcquireArgs(request: AcquireRequest): readonly string[] {
  validateSourceUrl(request.url);
  const modeArgs = request.captionsOnly
    ? ["--skip-download"]
    : request.audioOnly
      ? ["-f", "bestaudio[ext=m4a]/bestaudio"]
      : ["-f", "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best"];
  return [
    "--no-playlist",
    "--no-progress",
    "--no-warnings",
    "--write-subs",
    "--write-auto-subs",
    "--sub-langs",
    request.language ?? "en",
    "--sub-format",
    "vtt/srt/best",
    "-o",
    join(request.outputDir, "%(id)s.%(ext)s"),
    ...modeArgs,
    "--",
    request.url,
  ];
}

export function classifyYtDlpFailure(stderr: string): {
  readonly errorCode: AcquisitionErrorCode;
  readonly retryable: boolean;
} {
  const lower = stderr.toLowerCase();
  if (
    lower.includes("429") ||
    lower.includes("too many requests") ||
    lower.includes("rate limit")
  ) {
    return { errorCode: "rate_limited", retryable: true };
  }
  if (
    lower.includes("video unavailable") ||
    lower.includes("private video") ||
    lower.includes("not available") ||
    lower.includes("404")
  ) {
    return { errorCode: "unavailable", retryable: false };
  }
  if (lower.includes("unsupported url") || lower.includes("is not a valid url")) {
    return { errorCode: "invalid_url", retryable: false };
  }
  return { errorCode: "execution_failed", retryable: true };
}

function parseMetadataJson(stdout: string): {
  readonly sourceId: string;
  readonly metadata: VideoMetadata;
} {
  const p = JSON.parse(stdout) as Record<string, unknown>;
  return {
    sourceId: typeof p.id === "string" && p.id.length > 0 ? p.id : "unknown",
    metadata: {
      title: typeof p.title === "string" ? p.title : "",
      channel:
        typeof p.channel === "string"
          ? p.channel
          : typeof p.uploader === "string"
            ? p.uploader
            : "",
      durationSec: typeof p.duration === "number" && Number.isFinite(p.duration) ? p.duration : 0,
      ...(typeof p.upload_date === "string" ? { uploadDate: p.upload_date } : {}),
      ...(typeof p.is_live === "boolean" ? { isLive: p.is_live } : {}),
    },
  };
}

const extOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
};

function matchesSourcePrefix(entry: string, sourceId: string): boolean {
  return entry.startsWith(`${sourceId}.`);
}

function selectCaptionFile(
  entries: readonly string[],
  sourceId: string,
  language: string,
): string | undefined {
  const candidates = entries.filter(
    (entry) => matchesSourcePrefix(entry, sourceId) && CAPTION_EXTS.has(extOf(entry)),
  );
  const langLower = language.toLowerCase();
  const prefix = `${sourceId}.`.toLowerCase();
  return (
    candidates.find((entry) => {
      const rest = entry.toLowerCase().slice(prefix.length);
      return rest.startsWith(`${langLower}.`) || rest.startsWith(`${langLower}-`);
    }) ?? candidates[0]
  );
}

async function collectOutputEnvelope(
  request: AcquireRequest,
  probed: { readonly sourceId: string; readonly metadata: VideoMetadata },
  acquiredAt: string,
): Promise<AcquisitionEnvelope> {
  const entries = (await readdir(request.outputDir)).sort();
  const mediaFile = request.captionsOnly
    ? undefined
    : entries.find(
        (entry) => matchesSourcePrefix(entry, probed.sourceId) && MEDIA_EXTS.has(extOf(entry)),
      );
  const captionFile = selectCaptionFile(entries, probed.sourceId, request.language ?? "en");
  if ((request.captionsOnly && !captionFile) || (!mediaFile && !captionFile)) {
    return createFailedEnvelope({
      sourceUrl: request.url,
      sourceId: probed.sourceId,
      acquiredAt,
      errorCode: "execution_failed",
      message: request.captionsOnly
        ? `yt-dlp completed without producing caption files for source "${probed.sourceId}"`
        : `yt-dlp completed without producing media or caption files for source "${probed.sourceId}"`,
      retryable: false,
    });
  }
  const mediaKind: MediaKind = request.captionsOnly
    ? "captions"
    : request.audioOnly
      ? "audio"
      : "av";
  return createAcquiredEnvelope({
    sourceUrl: request.url,
    sourceId: probed.sourceId,
    acquiredAt,
    mediaKind,
    transcriptSource: captionFile ? "auto_captions" : "none",
    metadata: probed.metadata,
    ...(mediaFile ? { mediaPath: join(request.outputDir, mediaFile) } : {}),
    ...(captionFile ? { captionPath: join(request.outputDir, captionFile) } : {}),
  });
}

export function createYtDlpAdapter(runner: ProcessRunnerPort, binary = "yt-dlp"): MediaAcquirePort {
  const probeRaw = async (url: string) => {
    const out = await runner.run({
      command: binary,
      args: buildProbeArgs(url),
      timeoutMs: PROBE_TIMEOUT_MS,
    });
    if (out.missingBinary) {
      throw new Error(`Missing required binary "${binary}"`);
    }
    if (out.exitCode !== 0) {
      throw new Error(out.stderr.trim() || `yt-dlp probe exited with code ${out.exitCode}`);
    }
    return parseMetadataJson(out.stdout);
  };

  return {
    probeMetadata: async (url) => (await probeRaw(url)).metadata,
    async acquire(request: AcquireRequest): Promise<AcquisitionEnvelope> {
      const acquiredAt = new Date().toISOString();
      const fail = (
        sourceId: string,
        errorCode: AcquisitionErrorCode,
        message: string,
        retryable: boolean,
      ) =>
        createFailedEnvelope({
          sourceUrl: request.url,
          sourceId,
          acquiredAt,
          errorCode,
          message,
          retryable,
        });
      try {
        validateSourceUrl(request.url);
      } catch (error) {
        return fail(
          "invalid",
          "invalid_url",
          error instanceof Error ? error.message : String(error),
          false,
        );
      }
      await mkdir(request.outputDir, { recursive: true });
      let probed: { readonly sourceId: string; readonly metadata: VideoMetadata };
      try {
        probed = await probeRaw(request.url);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        const cls = classifyYtDlpFailure(msg);
        return fail("unknown", cls.errorCode, msg, cls.retryable);
      }
      const out = await runner.run({
        command: binary,
        args: buildAcquireArgs(request),
        timeoutMs: ACQUIRE_TIMEOUT_MS,
      });
      if (out.missingBinary) {
        return fail(
          probed.sourceId,
          "missing_dependency",
          `Missing required binary "${binary}"`,
          false,
        );
      }
      if (out.exitCode !== 0) {
        const cls = classifyYtDlpFailure(out.stderr);
        return fail(
          probed.sourceId,
          cls.errorCode,
          out.stderr.trim() || `yt-dlp exited with code ${out.exitCode}`,
          cls.retryable,
        );
      }
      return collectOutputEnvelope(request, probed, acquiredAt);
    },
  };
}

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

import type { RedactorPolicy } from "../core/policy.ts";
import type {
  OcrFrameFindings,
  OcrFramePort,
  OcrScanReport,
  OcrScanRequest,
  ProcessRunnerPort,
} from "../core/ports.ts";
import { redactText } from "../core/span-redactor.ts";

export interface OcrAdapterOptions {
  readonly policy: RedactorPolicy;
  readonly ffmpegBinary?: string;
  readonly tesseractBinary?: string;
  readonly stagingBaseDir?: string;
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"]);
const FFMPEG_TIMEOUT_MS = 120_000;
const TESSERACT_TIMEOUT_MS = 30_000;

export function classifyMediaPath(filePath: string): "image" | "video" {
  const ext = extname(filePath).toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext)) {
    return "image";
  }
  if (VIDEO_EXTENSIONS.has(ext)) {
    return "video";
  }
  throw new Error(`Unsupported media extension "${ext || "(none)"}" for ocr-scan`);
}

export function createOcrAdapter(
  runner: ProcessRunnerPort,
  options: OcrAdapterOptions,
): OcrFramePort {
  const ffmpeg = options.ffmpegBinary ?? "ffmpeg";
  const tesseract = options.tesseractBinary ?? "tesseract";
  const stagingBaseDir = options.stagingBaseDir ?? tmpdir();

  const runChecked = async (
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<string> => {
    const outcome = await runner.run({ command, args, timeoutMs });
    if (outcome.missingBinary) {
      throw new Error(`Missing binary "${command}"`);
    }
    if (outcome.exitCode !== 0) {
      throw new Error(outcome.stderr.trim() || `${command} exited with code ${outcome.exitCode}`);
    }
    return outcome.stdout;
  };

  const scanImageFile = async (
    imagePath: string,
    frameIndex: number,
    timestampSec: number,
    language: string,
  ): Promise<OcrFrameFindings> => {
    const extracted = await runChecked(
      tesseract,
      [imagePath, "stdout", "-l", language, "--psm", "6"],
      TESSERACT_TIMEOUT_MS,
    );
    const report = redactText(extracted, { policy: options.policy, source: "ocr" });
    return {
      frameIndex,
      timestampSec,
      sourcePath: imagePath,
      findings: report.findings,
    };
  };

  const scanMedia = async (request: OcrScanRequest): Promise<OcrScanReport> => {
    const mediaKind = classifyMediaPath(request.inputPath);
    if (mediaKind === "image") {
      const frame = await scanImageFile(request.inputPath, 0, 0, request.language);
      const frameFindings = frame.findings.length > 0 ? [frame] : [];
      return {
        inputPath: request.inputPath,
        mediaKind,
        framesScanned: 1,
        frameFindings,
        totalFindings: frame.findings.length,
      };
    }

    const stagingDir = await mkdtemp(join(stagingBaseDir, "text-redactor-ocr-"));
    try {
      await runChecked(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-i",
          request.inputPath,
          "-vf",
          `fps=${request.fps}`,
          "-frames:v",
          String(request.maxFrames),
          join(stagingDir, "frame-%04d.png"),
        ],
        FFMPEG_TIMEOUT_MS,
      );
      const frames = (await readdir(stagingDir))
        .filter((name) => /^frame-\d+\.png$/.test(name))
        .sort();
      const frameFindings: OcrFrameFindings[] = [];
      let totalFindings = 0;
      for (let idx = 0; idx < frames.length; idx += 1) {
        const frameName = frames[idx];
        if (!frameName) {
          continue;
        }
        const timestampSec = Number((idx / request.fps).toFixed(3));
        const result = await scanImageFile(
          join(stagingDir, frameName),
          idx,
          timestampSec,
          request.language,
        );
        if (result.findings.length > 0) {
          frameFindings.push({ ...result, sourcePath: frameName });
          totalFindings += result.findings.length;
        }
      }
      return {
        inputPath: request.inputPath,
        mediaKind,
        framesScanned: frames.length,
        frameFindings,
        totalFindings,
      };
    } finally {
      await rm(stagingDir, { recursive: true, force: true });
    }
  };

  return { scanMedia };
}

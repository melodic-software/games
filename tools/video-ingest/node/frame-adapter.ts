import { mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import {
  buildMontageArgs,
  type ContactSheetOptions,
  type ContactSheetPlan,
  planContactSheets,
} from "../core/contact-sheet-plan.ts";
import type {
  FrameComposePort,
  FrameExtractOutcome,
  FrameExtractRequest,
  ProcessRunnerPort,
} from "../core/ports.ts";

export interface FrameBinaries {
  readonly ffmpeg?: string;
  readonly ffprobe?: string;
  readonly magick?: string;
}

export function createFrameAdapter(
  runner: ProcessRunnerPort,
  binaries: FrameBinaries = {},
): FrameComposePort {
  const ffmpeg = binaries.ffmpeg ?? "ffmpeg";
  const ffprobe = binaries.ffprobe ?? "ffprobe";
  const magick = binaries.magick ?? "magick";

  const execChecked = async (
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<string> => {
    const out = await runner.run({ command, args, timeoutMs });
    if (out.missingBinary) {
      throw new Error(`Missing binary "${command}"`);
    }
    if (out.exitCode !== 0) {
      throw new Error(out.stderr.trim() || `${command} exited with code ${out.exitCode}`);
    }
    return out.stdout;
  };

  const probeDuration = async (videoPath: string): Promise<number> => {
    const stdout = await execChecked(
      ffprobe,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        videoPath,
      ],
      15_000,
    );
    const seconds = Number.parseFloat(stdout.trim());
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new Error(`ffprobe returned invalid duration "${stdout.trim()}"`);
    }
    return seconds;
  };

  const extractFrames = async (request: FrameExtractRequest): Promise<FrameExtractOutcome> => {
    const durationSec = await probeDuration(request.videoPath);
    await mkdir(request.outputDir, { recursive: true });
    const stagingDir = await mkdtemp(join(request.outputDir, ".extract-"));
    try {
      await execChecked(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-i",
          request.videoPath,
          "-vf",
          `select='gt(scene,${request.sceneThreshold})'`,
          "-vsync",
          "vfr",
          "-frames:v",
          String(request.maxFrames),
          join(stagingDir, "frame-%04d.png"),
        ],
        180_000,
      );
      const created = (await readdir(stagingDir)).filter((name) => name.endsWith(".png")).sort();
      const framePaths: string[] = [];
      for (const name of created) {
        const dest = join(request.outputDir, name);
        await rename(join(stagingDir, name), dest);
        framePaths.push(dest);
      }
      return { framePaths, durationSec };
    } finally {
      await rm(stagingDir, { recursive: true, force: true });
    }
  };

  const composeContactSheet = async (
    framePaths: readonly string[],
    outputPath: string,
    options?: ContactSheetOptions,
  ): Promise<ContactSheetPlan> => {
    const plan = planContactSheets(framePaths, outputPath, options);
    for (const page of plan.pages) {
      await execChecked(magick, buildMontageArgs(page, plan), 60_000);
    }
    return plan;
  };

  return { probeDuration, extractFrames, composeContactSheet };
}

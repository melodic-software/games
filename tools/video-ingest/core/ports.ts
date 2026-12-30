import type { ContactSheetOptions, ContactSheetPlan } from "./contact-sheet-plan.ts";
import type { AcquisitionEnvelope, TranscriptDocument, VideoMetadata } from "./envelope.ts";
import type { AsrEngineId } from "./policy.ts";

export interface ProcessSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly timeoutMs?: number;
  readonly env?: Readonly<Record<string, string | undefined>>;
}
export interface ProcessOutcome {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly missingBinary: boolean;
}
export interface ProcessRunnerPort {
  run(spec: ProcessSpec): Promise<ProcessOutcome>;
}
export interface BinaryProbeResult {
  readonly found: boolean;
  readonly resolvedPath?: string;
  readonly version?: string;
  readonly detail?: string;
}
export interface BinaryProbePort {
  locate(binary: string): Promise<string | undefined>;
  runVersionCheck(
    binary: string,
    args: readonly string[],
    versionPattern?: RegExp,
  ): Promise<BinaryProbeResult>;
}
export interface AcquireRequest {
  readonly url: string;
  readonly outputDir: string;
  readonly audioOnly?: boolean;
  readonly captionsOnly?: boolean;
  readonly language?: string;
}
export interface MediaAcquirePort {
  probeMetadata(url: string): Promise<VideoMetadata>;
  acquire(request: AcquireRequest): Promise<AcquisitionEnvelope>;
}
export interface TranscribeRequest {
  readonly mediaPath: string;
  readonly terms?: readonly string[];
  readonly windowSeconds?: number;
}
export interface AsrEnginePort {
  readonly id: AsrEngineId;
  readonly label: string;
  readonly binary: string;
  readonly supportsTermHints: boolean;
  readonly installHint: string;
  readonly tradeOffIfSkipped: string;
  probe(probePort: BinaryProbePort): Promise<BinaryProbeResult>;
  transcribe(request: TranscribeRequest): Promise<TranscriptDocument>;
}
export interface FrameExtractRequest {
  readonly videoPath: string;
  readonly outputDir: string;
  readonly maxFrames: number;
  readonly sceneThreshold: number;
}
export interface FrameExtractOutcome {
  readonly framePaths: readonly string[];
  readonly durationSec: number;
}
export interface FrameComposePort {
  probeDuration(videoPath: string): Promise<number>;
  extractFrames(request: FrameExtractRequest): Promise<FrameExtractOutcome>;
  composeContactSheet(
    framePaths: readonly string[],
    outputPath: string,
    options?: ContactSheetOptions,
  ): Promise<ContactSheetPlan>;
}
export interface ThrottleLockPort {
  withSlot<T>(task: () => Promise<T>): Promise<T>;
}

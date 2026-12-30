export type FindingCategory = "secret" | "pii";
export type FindingSource = "catalog" | "builtin" | "gitleaks" | "ocr";

export interface RedactionFinding {
  readonly ruleId: string;
  readonly category: FindingCategory;
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly fingerprint: string;
  readonly source: FindingSource;
}
export interface CapabilityAdvisory {
  readonly code: "preferred_unavailable";
  readonly preferred: string;
  readonly fallback: string;
  readonly tradeOff: string;
  readonly installHint: string;
  readonly reason: string;
}
export interface RedactionReport {
  readonly redactedText: string;
  readonly findings: readonly RedactionFinding[];
  readonly advisories: readonly CapabilityAdvisory[];
}
export interface RawCatalogRule {
  readonly id: string;
  readonly regex: string;
  readonly keywords?: readonly string[];
  readonly entropy?: number;
  readonly secretGroup?: number;
}
export interface RawCatalogDocument {
  readonly source_version?: string;
  readonly rules: readonly RawCatalogRule[];
}
export interface CompiledRule {
  readonly id: string;
  readonly regex: RegExp;
  readonly keywords: readonly string[];
  readonly entropy?: number;
  readonly secretGroup?: number;
}
export interface CompiledCatalog {
  readonly sourceVersion: string;
  readonly rules: readonly CompiledRule[];
  readonly skipped: Readonly<Record<string, string>>;
}
export interface RuleCatalogPort {
  load(): CompiledCatalog;
}
export interface ExternalScannerPort {
  readonly id: string;
  scanText(text: string): Promise<readonly RedactionFinding[]>;
}
export interface OcrFrameFindings {
  readonly frameIndex: number;
  readonly timestampSec: number;
  readonly sourcePath: string;
  readonly findings: readonly RedactionFinding[];
}
export interface OcrScanRequest {
  readonly inputPath: string;
  readonly fps: number;
  readonly maxFrames: number;
  readonly language: string;
}
export interface OcrScanReport {
  readonly inputPath: string;
  readonly mediaKind: "image" | "video";
  readonly framesScanned: number;
  readonly frameFindings: readonly OcrFrameFindings[];
  readonly totalFindings: number;
}
export interface OcrFramePort {
  scanMedia(request: OcrScanRequest): Promise<OcrScanReport>;
}
export interface ExecSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly stdin?: string;
  readonly timeoutMs?: number;
  readonly env?: Readonly<Record<string, string | undefined>>;
}
export interface ExecOutcome {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly missingBinary: boolean;
}
export interface ProcessRunnerPort {
  run(spec: ExecSpec): Promise<ExecOutcome>;
}
export interface ProbeResult {
  readonly found: boolean;
  readonly resolvedPath?: string;
  readonly version?: string;
  readonly detail?: string;
}
export interface BinaryProbePort {
  locate(binary: string): Promise<string | undefined>;
  checkVersion(binary: string, args: readonly string[], pattern?: RegExp): Promise<ProbeResult>;
}

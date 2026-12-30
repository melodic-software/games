import { JOB_ID_RE, RUN_ID_RE } from "./envelope.ts";
import type { PullPolicy } from "./policy.ts";

export interface CapabilityAdvisory {
  readonly code: "preferred_unavailable";
  readonly preferred: string;
  readonly fallback: string;
  readonly tradeOff: string;
  readonly installHint: string;
  readonly reason: string;
}

export interface RawArtifactItem {
  readonly id: number;
  readonly name: string;
  readonly sizeBytes: number;
  readonly expired: boolean;
  readonly createdAt: string;
  readonly runId?: string;
  readonly headRepositoryId?: number;
  readonly repositoryId?: number;
}

export interface MatchedArtifact {
  readonly kind: "matched";
  readonly id: number;
  readonly name: string;
  readonly runId: string;
  readonly jobId: string;
  readonly attempt: number;
  readonly sizeBytes: number;
  readonly createdAt: string;
}

export type IgnoredArtifactReason =
  "prefix_mismatch" | "invalid_name" | "expired" | "fork_artifact" | "oversized";

export interface IgnoredArtifact {
  readonly kind: "ignored";
  readonly id: number;
  readonly name: string;
  readonly reason: IgnoredArtifactReason;
}

export type ClassifiedArtifact = MatchedArtifact | IgnoredArtifact;

export type ArtifactSelector =
  | { readonly kind: "run"; readonly runId: string }
  | { readonly kind: "artifact"; readonly artifactId: number };

export type EntryPathCheck =
  | { readonly ok: true; readonly entryName: string }
  | { readonly ok: false; readonly reason: string };

const ATTEMPT_RE = /^([1-9][0-9]{0,4})$/;
const SEALED_ENTRY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.sealed$/;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;
const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const OUTPUT_SUFFIX_RE = /^[a-z0-9][a-z0-9.-]{0,31}$/;

export function isValidRepo(repo: string): boolean {
  if (!REPO_RE.test(repo)) {
    return false;
  }
  const name = repo.split("/")[1] ?? "";
  return name !== "." && name !== "..";
}

export function parseArtifactName(
  name: string,
  prefix = "lane-transcript-",
): { readonly jobId: string; readonly attempt: number } | undefined {
  if (!name.startsWith(prefix)) {
    return undefined;
  }
  const rest = name.slice(prefix.length);
  const lastDash = rest.lastIndexOf("-");
  if (lastDash <= 0) {
    return undefined;
  }
  const jobId = rest.slice(0, lastDash);
  const attemptText = rest.slice(lastDash + 1);
  if (!JOB_ID_RE.test(jobId) || !ATTEMPT_RE.test(attemptText)) {
    return undefined;
  }
  return { jobId, attempt: Number.parseInt(attemptText, 10) };
}

export function classifyArtifact(raw: RawArtifactItem, policy: PullPolicy): ClassifiedArtifact {
  if (!raw.name.startsWith(policy.artifactPrefix)) {
    return { kind: "ignored", id: raw.id, name: raw.name, reason: "prefix_mismatch" };
  }
  const parsed = parseArtifactName(raw.name, policy.artifactPrefix);
  if (!parsed || !raw.runId || !RUN_ID_RE.test(raw.runId)) {
    return { kind: "ignored", id: raw.id, name: raw.name, reason: "invalid_name" };
  }
  if (raw.expired) {
    return { kind: "ignored", id: raw.id, name: raw.name, reason: "expired" };
  }
  if (
    raw.headRepositoryId !== undefined &&
    raw.repositoryId !== undefined &&
    raw.headRepositoryId !== raw.repositoryId
  ) {
    return { kind: "ignored", id: raw.id, name: raw.name, reason: "fork_artifact" };
  }
  if (raw.sizeBytes > policy.maxArchiveBytes) {
    return { kind: "ignored", id: raw.id, name: raw.name, reason: "oversized" };
  }
  return {
    kind: "matched",
    id: raw.id,
    name: raw.name,
    runId: raw.runId,
    jobId: parsed.jobId,
    attempt: parsed.attempt,
    sizeBytes: raw.sizeBytes,
    createdAt: raw.createdAt,
  };
}

export function selectTargetArtifacts(
  records: readonly ClassifiedArtifact[],
  selector: ArtifactSelector,
): readonly MatchedArtifact[] {
  const matched = records.filter((record): record is MatchedArtifact => record.kind === "matched");
  const filtered =
    selector.kind === "artifact"
      ? matched.filter((record) => record.id === selector.artifactId)
      : matched.filter((record) => record.runId === selector.runId);
  return [...filtered].sort(
    (left, right) => left.name.localeCompare(right.name) || left.id - right.id,
  );
}

export function validateArchiveEntryPath(entryPath: string): EntryPathCheck {
  if (entryPath.length === 0 || entryPath.includes("\0")) {
    return { ok: false, reason: "archive entry path is empty or contains NUL byte" };
  }
  if (entryPath.startsWith("/") || entryPath.startsWith("\\") || WINDOWS_DRIVE_RE.test(entryPath)) {
    return { ok: false, reason: `archive entry "${entryPath}" uses an absolute path` };
  }
  if (entryPath.includes("/") || entryPath.includes("\\") || entryPath.includes("..")) {
    return { ok: false, reason: `archive entry "${entryPath}" escapes flat archive root` };
  }
  if (!SEALED_ENTRY_RE.test(entryPath)) {
    return { ok: false, reason: `archive entry "${entryPath}" is not a valid sealed payload name` };
  }
  return { ok: true, entryName: entryPath };
}

export function safeOutputFileName(
  runId: string,
  attempt: number,
  jobId: string,
  suffix: string,
): string {
  if (
    !RUN_ID_RE.test(runId) ||
    !Number.isInteger(attempt) ||
    attempt < 1 ||
    !JOB_ID_RE.test(jobId) ||
    !OUTPUT_SUFFIX_RE.test(suffix)
  ) {
    throw new Error("cannot form safe output filename from invalid artifact identifiers");
  }
  return `${runId}-${attempt}-${jobId}.${suffix}`;
}

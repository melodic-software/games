import { lstat, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  isValidRepo,
  type RawArtifactItem,
  validateArchiveEntryPath,
} from "../core/artifact-model.ts";
import { RUN_ID_RE } from "../core/envelope.ts";
import type {
  ArtifactDownloadSpec,
  ArtifactListQuery,
  ArtifactSourcePort,
  ExtractedArchive,
  ProcessRunnerPort,
} from "../core/ports.ts";
import { createProcessRunner } from "./process-runner.ts";
import { extractSafeZipEntries } from "./zip-extract.ts";

interface GhArtifactWire {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly size_in_bytes?: unknown;
  readonly expired?: unknown;
  readonly created_at?: unknown;
  readonly workflow_run?: {
    readonly id?: unknown;
    readonly head_repository_id?: unknown;
    readonly repository_id?: unknown;
  };
}

function toRawArtifact(item: GhArtifactWire, fallbackRunId?: string): RawArtifactItem | undefined {
  if (typeof item.id !== "number" || typeof item.name !== "string") {
    return undefined;
  }
  const runIdValue = item.workflow_run?.id;
  const runId =
    typeof runIdValue === "number" || typeof runIdValue === "string"
      ? String(runIdValue)
      : fallbackRunId;
  return {
    id: item.id,
    name: item.name,
    sizeBytes: typeof item.size_in_bytes === "number" ? item.size_in_bytes : 0,
    expired: Boolean(item.expired),
    createdAt: typeof item.created_at === "string" ? item.created_at : "",
    ...(runId === undefined ? {} : { runId }),
    ...(typeof item.workflow_run?.head_repository_id === "number"
      ? { headRepositoryId: item.workflow_run.head_repository_id }
      : {}),
    ...(typeof item.workflow_run?.repository_id === "number"
      ? { repositoryId: item.workflow_run.repository_id }
      : {}),
  };
}

async function readSafeExtractedDir(
  dir: string,
  maxArchiveBytes: number,
): Promise<ReadonlyMap<string, Uint8Array>> {
  const entries = new Map<string, Uint8Array>();
  let totalBytes = 0;
  for (const dirent of await readdir(dir, { withFileTypes: true })) {
    const check = validateArchiveEntryPath(dirent.name);
    if (!check.ok) {
      throw new Error(`unsafe extracted artifact entry: ${check.reason}`);
    }
    const full = join(dir, dirent.name);
    const stat = await lstat(full);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error(`unsafe extracted artifact entry "${dirent.name}": must be a regular file`);
    }
    if (totalBytes + stat.size > maxArchiveBytes) {
      throw new Error(`extracted artifact exceeds maxArchiveBytes (${maxArchiveBytes})`);
    }
    const buf = await readFile(full);
    totalBytes += buf.byteLength;
    entries.set(check.entryName, new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
  }
  return entries;
}

async function runGhApiJson<T>(
  runner: ProcessRunnerPort,
  endpoint: string,
  timeoutMs: number,
): Promise<T> {
  const res = await runner.exec("gh", ["api", endpoint], { timeoutMs });
  if (res.notFound || res.code !== 0) {
    throw new Error(`gh api failed: ${res.stderrText.trim() || `exit ${res.code}`}`);
  }
  return JSON.parse(res.stdoutText) as T;
}

async function downloadViaRunCommand(
  runner: ProcessRunnerPort,
  spec: ArtifactDownloadSpec,
  timeoutMs: number,
): Promise<ExtractedArchive> {
  const staging = await mkdtemp(join(tmpdir(), "lane-transcript-pull-"));
  try {
    const res = await runner.exec(
      "gh",
      [
        "run",
        "download",
        spec.artifact.runId,
        "--repo",
        spec.repo,
        "--name",
        spec.artifact.name,
        "--dir",
        staging,
      ],
      { timeoutMs },
    );
    if (res.notFound || res.code !== 0) {
      throw new Error(`gh run download failed: ${res.stderrText.trim() || `exit ${res.code}`}`);
    }
    return { entries: await readSafeExtractedDir(staging, spec.maxArchiveBytes) };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function downloadViaApiZip(
  runner: ProcessRunnerPort,
  spec: ArtifactDownloadSpec,
  timeoutMs: number,
): Promise<ExtractedArchive> {
  const res = await runner.exec(
    "gh",
    ["api", `repos/${spec.repo}/actions/artifacts/${spec.artifact.id}/zip`],
    { timeoutMs },
  );
  if (res.notFound || res.code !== 0) {
    throw new Error(`gh api artifact zip failed: ${res.stderrText.trim() || `exit ${res.code}`}`);
  }
  if (res.stdoutBytes.byteLength > spec.maxArchiveBytes) {
    throw new Error(`downloaded zip exceeds maxArchiveBytes (${spec.maxArchiveBytes})`);
  }
  return { entries: extractSafeZipEntries(res.stdoutBytes, spec.maxArchiveBytes) };
}

function validateListQuery(query: ArtifactListQuery): void {
  if (!isValidRepo(query.repo)) {
    throw new Error(`invalid repository "${query.repo}" (expected owner/name)`);
  }
  if (query.runId !== undefined && !RUN_ID_RE.test(query.runId)) {
    throw new Error(`invalid run id "${query.runId}"`);
  }
  if (
    query.artifactId !== undefined &&
    (!Number.isSafeInteger(query.artifactId) || query.artifactId < 1)
  ) {
    throw new Error(`invalid artifact id "${String(query.artifactId)}"`);
  }
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100) {
    throw new Error(`invalid list limit "${String(query.limit)}" (expected integer in 1..100)`);
  }
}

export function createGhArtifactAdapter(
  runner: ProcessRunnerPort = createProcessRunner(),
  timeoutMs = 60_000,
): ArtifactSourcePort {
  const listArtifacts = async (query: ArtifactListQuery): Promise<readonly RawArtifactItem[]> => {
    validateListQuery(query);
    if (query.artifactId !== undefined) {
      const wire = await runGhApiJson<GhArtifactWire>(
        runner,
        `repos/${query.repo}/actions/artifacts/${query.artifactId}`,
        timeoutMs,
      );
      const single = toRawArtifact(wire);
      return single ? [single] : [];
    }
    const endpoint = query.runId
      ? `repos/${query.repo}/actions/runs/${query.runId}/artifacts?per_page=${query.limit}`
      : `repos/${query.repo}/actions/artifacts?per_page=${query.limit}`;
    const parsed = await runGhApiJson<{ readonly artifacts?: readonly GhArtifactWire[] }>(
      runner,
      endpoint,
      timeoutMs,
    );
    return (parsed.artifacts ?? [])
      .map((entry) => toRawArtifact(entry, query.runId))
      .filter((item): item is RawArtifactItem => item !== undefined);
  };

  const downloadSingle = async (spec: ArtifactDownloadSpec): Promise<ExtractedArchive> => {
    if (!isValidRepo(spec.repo)) {
      throw new Error(`invalid repository "${spec.repo}" (expected owner/name)`);
    }
    return spec.strategy === "run_download"
      ? downloadViaRunCommand(runner, spec, timeoutMs)
      : downloadViaApiZip(runner, spec, timeoutMs);
  };

  return { listArtifacts, downloadSingle };
}

import { DiagnosticError } from "./errors.ts";
import {
  asNumber,
  asString,
  type GhRunner,
  parseJsonObject,
  parsePaginatedArray,
} from "./transport.ts";

const REPOSITORY_NAME =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/(?:\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,98}|[A-Za-z0-9][A-Za-z0-9._-]{0,99})$/;
const COMPLETED_RUN_STATUS = "completed";

export type ResourceKind = "issue" | "pr" | "run";

export interface RunSummary {
  readonly id: number;
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly htmlUrl: string;
}

export interface RunJobSummary {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
}

export interface RunStatusSummary extends RunSummary {
  readonly jobs: readonly RunJobSummary[];
}

export interface PrStatusSummary {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly isDraft: boolean;
  readonly mergeStateStatus: string;
  readonly url: string;
}

export function isRepositoryName(value: string): boolean {
  return REPOSITORY_NAME.test(value) && !value.includes("..");
}

export function assertRepositoryName(repository: string): string {
  const trimmed = repository.trim();
  if (!isRepositoryName(trimmed)) {
    throw new DiagnosticError(
      "USAGE",
      `Invalid repository "${repository}": expected owner/name.`,
      "Pass a repository in owner/name format, e.g. acme/demo-app.",
    );
  }
  return trimmed;
}

export function assertPositiveInt(value: number, label: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new DiagnosticError("USAGE", `Invalid ${label}: expected a positive integer.`);
  }
  return value;
}

export function buildGitHubResourceUrl(repository: string, kind: ResourceKind, id: number): string {
  switch (kind) {
    case "issue":
      return `https://github.com/${repository}/issues/${id}`;
    case "pr":
      return `https://github.com/${repository}/pull/${id}`;
    case "run":
      return `https://github.com/${repository}/actions/runs/${id}`;
  }
}

export function toRunSummary(run: Record<string, unknown>, runId: number): RunSummary {
  return {
    id: asNumber(run.id) ?? runId,
    name: asString(run.name),
    status: asString(run.status),
    conclusion: typeof run.conclusion === "string" ? run.conclusion : null,
    htmlUrl: asString(run.html_url),
  };
}

export function isRunCompleted(run: Pick<RunSummary, "status">): boolean {
  return run.status.toLowerCase() === COMPLETED_RUN_STATUS;
}

export async function readRunJobs(
  runner: GhRunner,
  request: {
    readonly repository: string;
    readonly runId: number;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<readonly RunJobSummary[]> {
  const path = `/repos/${request.repository}/actions/runs/${request.runId}/jobs?per_page=100`;
  const out = await runner.runGh(["api", "--paginate", "--slurp", path], {
    signal: request.signal,
  });
  return parsePaginatedArray(out, "jobs").map((job) => ({
    name: asString(job.name),
    status: asString(job.status),
    conclusion: typeof job.conclusion === "string" ? job.conclusion : null,
  }));
}

export async function readPrStatus(
  runner: GhRunner,
  request: {
    readonly repository: string;
    readonly prNumber: number;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<PrStatusSummary> {
  const fields = "number,title,state,isDraft,mergeStateStatus,url";
  const out = await runner.runGh(
    ["pr", "view", String(request.prNumber), "-R", request.repository, "--json", fields],
    { signal: request.signal },
  );
  const doc = parseJsonObject(out, "pr status");
  return {
    number: asNumber(doc.number) ?? request.prNumber,
    title: asString(doc.title),
    state: asString(doc.state),
    isDraft: Boolean(doc.isDraft),
    mergeStateStatus: asString(doc.mergeStateStatus),
    url: asString(doc.url),
  };
}

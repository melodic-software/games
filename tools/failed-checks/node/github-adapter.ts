import {
  asNumber,
  asString,
  type CooldownLatchPort,
  createDiskEtagCache,
  createFileCooldownLatch,
  createGhRunner,
  DiagnosticError,
  type EtagCachePort,
  type ExecPort,
  type GhRunner,
  parseExternalJson,
  parseJsonObject,
  splitRepo,
} from "@melodic-software/github-cli/src";

import {
  FAILED_CONCLUSIONS,
  isRecord,
  toCheckRunSummaries,
  toWorkflowJobRecords,
} from "../core/github-mappers.ts";
import type { ChecksReadPort, LogArchivePort, ProcessRunnerPort } from "../core/ports.ts";
import { createNodeProcessRunner } from "./preflight.ts";

const LOG_DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_API_PAGES = 10;

export interface GitHubAdapterOptions {
  readonly exec?: ExecPort | undefined;
  readonly ghCommand?: string | undefined;
  readonly etagCache?: EtagCachePort | undefined;
  readonly cooldownLatch?: CooldownLatchPort | undefined;
  readonly processRunner?: ProcessRunnerPort | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly now?: (() => number) | undefined;
}

export interface GitHubAdapterBundle {
  readonly checksRead: ChecksReadPort;
  readonly logArchive: LogArchivePort;
  readonly runner: GhRunner;
}

async function fetchPages(
  runner: GhRunner,
  basePath: string,
  field: string | undefined,
  signal?: AbortSignal,
): Promise<readonly Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = [];
  for (let page = 1; page <= MAX_API_PAGES; page += 1) {
    const sep = basePath.includes("?") ? "&" : "?";
    const raw = await runner.runGh(["api", `${basePath}${sep}per_page=100&page=${page}`], {
      signal,
    });
    const parsed = parseExternalJson(raw, basePath);
    const batch =
      field === undefined
        ? Array.isArray(parsed)
          ? parsed
          : []
        : isRecord(parsed) && Array.isArray(parsed[field])
          ? (parsed[field] as unknown[])
          : [];
    items.push(...batch.filter(isRecord));
    if (batch.length < 100) {
      break;
    }
  }
  return items;
}

export function createGitHubAdapter(options: GitHubAdapterOptions = {}): GitHubAdapterBundle {
  const ghCommand = options.ghCommand ?? "gh";
  const processRunner = options.processRunner ?? createNodeProcessRunner();
  const runner = createGhRunner({
    exec: options.exec,
    ghCommand,
    etagCache: options.etagCache ?? createDiskEtagCache(),
    cooldownLatch: options.cooldownLatch ?? createFileCooldownLatch(),
    now: options.now,
  });

  const repoPrefix = (repo: string): string => {
    const { owner, name } = splitRepo(repo);
    return `/repos/${owner}/${name}`;
  };

  const readPrRecord = async (repo: string, prNumber: number, signal?: AbortSignal) =>
    parseJsonObject(
      await runner.runGh(["api", `${repoPrefix(repo)}/pulls/${prNumber}`], { signal }),
      `pull request #${prNumber}`,
    );

  const checksRead: ChecksReadPort = {
    async readPrHeadSha(repo, prNumber, signal) {
      const pr = await readPrRecord(repo, prNumber, signal);
      const sha = isRecord(pr.head) ? asString(pr.head.sha) : "";
      if (sha.length === 0) {
        throw new DiagnosticError("UPSTREAM_FAILED", `PR #${prNumber} response missing head SHA.`);
      }
      return sha;
    },

    async listCheckRuns(repo, headSha, signal) {
      const rows = await fetchPages(
        runner,
        `${repoPrefix(repo)}/commits/${headSha}/check-runs`,
        "check_runs",
        signal,
      );
      return toCheckRunSummaries(rows);
    },

    listCheckAnnotations: (repo, checkRunId, signal) =>
      fetchPages(
        runner,
        `${repoPrefix(repo)}/check-runs/${checkRunId}/annotations`,
        undefined,
        signal,
      ),

    async listRunJobs(repo, runId, signal) {
      const rows = await fetchPages(
        runner,
        `${repoPrefix(repo)}/actions/runs/${runId}/jobs`,
        "jobs",
        signal,
      );
      return toWorkflowJobRecords(rows);
    },

    async findLatestFailedRunId(repo, prNumber, signal) {
      const sha = await checksRead.readPrHeadSha(repo, prNumber, signal);
      const raw = await runner.runGh(
        ["api", `${repoPrefix(repo)}/actions/runs?head_sha=${sha}&per_page=20`],
        { signal },
      );
      const parsed = parseJsonObject(raw, "workflow runs");
      const records = Array.isArray(parsed.workflow_runs)
        ? parsed.workflow_runs.filter(isRecord)
        : [];
      const failed = records.find(
        (item) =>
          typeof item.conclusion === "string" &&
          FAILED_CONCLUSIONS.has(item.conclusion.toLowerCase()),
      );
      return asNumber(failed?.id);
    },
  };

  const logArchive: LogArchivePort = {
    async downloadRunLogsZip(repo, runId, maxArchiveBytes, signal) {
      const outcome = await processRunner.run({
        command: ghCommand,
        args: ["api", `${repoPrefix(repo)}/actions/runs/${runId}/logs`],
        timeoutMs: LOG_DOWNLOAD_TIMEOUT_MS,
        maxBytes: maxArchiveBytes + 1,
        env: options.env,
        signal,
      });
      if (outcome.missingBinary || outcome.exitCode !== 0) {
        throw new DiagnosticError(
          "UPSTREAM_FAILED",
          `gh api run logs failed: ${outcome.stderr.trim() || `exit ${outcome.exitCode ?? 1}`}`,
        );
      }
      if (outcome.stdoutBytes.byteLength > maxArchiveBytes) {
        throw new DiagnosticError(
          "UPSTREAM_FAILED",
          `run logs archive exceeds maxArchiveBytes (${maxArchiveBytes})`,
        );
      }
      return outcome.stdoutBytes;
    },
  };

  return { checksRead, logArchive, runner };
}

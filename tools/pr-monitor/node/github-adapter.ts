import {
  asNumber,
  asString,
  buildGitHubResourceUrl,
  type CooldownLatchPort,
  classifyEventListenFallback,
  createDiskEtagCache,
  createFileCooldownLatch,
  createGhRunner,
  DiagnosticError,
  type EtagCachePort,
  type ExecPort,
  type GhRunner,
  MS_PER_SECOND,
  parseExternalJson,
  parseJsonObject,
  splitRepo,
} from "@melodic-software/github-cli/src";

import {
  buildPrGraphqlArgs,
  FAILED_CONCLUSIONS,
  isRecord,
  parsePrGraphqlExtras,
  toCheckRunSummaries,
  toPrSnapshot,
  toWorkflowJobRecords,
} from "../core/github-mappers.ts";
import type {
  EventStreamPort,
  LogArchivePort,
  ProcessRunnerPort,
  PrReadPort,
} from "../core/ports.ts";
import { createNodeProcessRunner } from "./preflight.ts";

const EVENT_LISTEN_TIMEOUT_EXIT = 8;
const LOG_DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_API_PAGES = 10;
const WATCHED_PR_EVENTS = [
  "com.github.pull_request.check_suite.status.changed.v1",
  "com.github.pull_request.state.changed.v1",
  "com.github.pull_request.head.changed.v1",
  "com.github.pull_request.merge_conflict.v1",
  "com.github.pull_request.review.submitted.v1",
];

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
  readonly prRead: PrReadPort;
  readonly eventStream: EventStreamPort;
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

  const readCommitStatuses = async (
    prefix: string,
    headSha: string,
    signal?: AbortSignal,
  ): Promise<readonly unknown[]> => {
    if (headSha.length === 0) {
      return [];
    }
    const parsed = parseJsonObject(
      await runner.runGh(["api", `${prefix}/commits/${headSha}/status`], { signal }),
      "commit status",
    );
    return Array.isArray(parsed.statuses) ? parsed.statuses : [];
  };

  const readGraphqlExtras = async (repo: string, prNumber: number, signal?: AbortSignal) => {
    const { owner, name } = splitRepo(repo);
    const raw = await runner.runGh(buildPrGraphqlArgs(owner, name, prNumber), { signal });
    return parsePrGraphqlExtras(parseExternalJson(raw, "pr graphql settlement"));
  };

  const prRead: PrReadPort = {
    async readPrSnapshot(repo, prNumber, signal) {
      const prefix = repoPrefix(repo);
      const pr = await readPrRecord(repo, prNumber, signal);
      const headSha = isRecord(pr.head) ? asString(pr.head.sha) : "";
      const [rawChecks, commitStatuses, rawReviews, gql] = await Promise.all([
        headSha.length > 0
          ? fetchPages(runner, `${prefix}/commits/${headSha}/check-runs`, "check_runs", signal)
          : Promise.resolve([]),
        readCommitStatuses(prefix, headSha, signal),
        fetchPages(runner, `${prefix}/pulls/${prNumber}/reviews`, undefined, signal),
        readGraphqlExtras(repo, prNumber, signal),
      ]);
      return toPrSnapshot(pr, prNumber, rawChecks, rawReviews, {
        commitStatuses,
        unresolvedThreads: gql.unresolvedThreads,
        isInMergeQueue: gql.isInMergeQueue,
      });
    },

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
      const sha = await prRead.readPrHeadSha(repo, prNumber, signal);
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

  const eventStream: EventStreamPort = {
    async listen(request) {
      const resourceUrl = buildGitHubResourceUrl(request.repository, "pr", request.prNumber);
      const args = [
        "event",
        "listen",
        "--resource",
        resourceUrl,
        "--event",
        WATCHED_PR_EVENTS.join(","),
        "--timeout",
        `${request.timeoutSeconds}s`,
      ];
      const timeoutMs = Math.max(1, request.timeoutSeconds) * MS_PER_SECOND;
      const res =
        options.exec === undefined
          ? await processRunner.run({
              command: ghCommand,
              args,
              timeoutMs,
              env: options.env,
              signal: request.signal,
            })
          : await options.exec.execFile(runner.gh, args, { timeoutMs, signal: request.signal });
      if (res.aborted || request.signal?.aborted) {
        throw new DiagnosticError("ABORTED", "Event listen cancelled by caller signal.");
      }
      if (res.exitCode === EVENT_LISTEN_TIMEOUT_EXIT || res.timedOut) {
        return { kind: "timeout" };
      }
      if (res.exitCode !== 0) {
        const exitCode = res.exitCode ?? 1;
        const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${exitCode}`;
        const classified = classifyEventListenFallback(detail, exitCode);
        return {
          kind: "unavailable",
          detail,
          fallback: classified.fallback,
          advisory: classified.advisory,
        };
      }
      const line = res.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find((s) => s.startsWith("{") && s.endsWith("}"));
      return {
        kind: "event",
        event: line === undefined ? null : parseExternalJson(line, "gh event listen"),
      };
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

  return { prRead, eventStream, logArchive, runner };
}

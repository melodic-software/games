import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { FAILED_CONCLUSIONS } from "../core/github-mappers.ts";
import { selectFailedLogEntries } from "../core/log-extractor.ts";
import { type PrMonitorPolicy, parsePolicy } from "../core/policy.ts";
import type {
  EventStreamPort,
  LogArchivePort,
  MonitorClockPort,
  ProcessRunnerPort,
  PrReadPort,
} from "../core/ports.ts";
import { isValidRepoName, parsePositiveIntFlag } from "../core/settlement.ts";
import {
  EXIT_PRECONDITION,
  formatAdvisory,
  formatMissingGh,
  probeGhCapability,
  probePrMonitorCapabilities,
} from "./preflight.ts";
import { decodeLogArchive } from "./zip-logs.ts";

export interface CliRuntime {
  readonly policy: PrMonitorPolicy;
  readonly runner: ProcessRunnerPort;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly prRead: PrReadPort;
  readonly eventStream: EventStreamPort;
  readonly logArchive: LogArchivePort;
  readonly clock: MonitorClockPort;
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
}

export const emitJson = (rt: CliRuntime, payload: unknown): void => {
  rt.stdout(`${JSON.stringify(payload, null, 2)}\n`);
};

export const failUsage = (rt: CliRuntime, message: string): number => {
  rt.stderr(`pr-monitor: ${message}\n`);
  return EXIT_PRECONDITION;
};

export const parseStrictFlags = <O extends NonNullable<Parameters<typeof parseArgs>[0]>["options"]>(
  args: readonly string[],
  options: O,
) => parseArgs({ args: [...args], options, strict: true, allowPositionals: false }).values;

export const loadPolicy = async (
  filePath: string | undefined,
  fallback: PrMonitorPolicy,
): Promise<PrMonitorPolicy> =>
  filePath === undefined ? fallback : parsePolicy(JSON.parse(await readFile(filePath, "utf8")));

export async function requireGh(rt: CliRuntime, asJson: boolean): Promise<boolean> {
  const gh = await probeGhCapability(rt.runner, rt.env);
  if (gh.ok) {
    return true;
  }
  if (asJson) {
    emitJson(rt, { ok: false, exitCode: EXIT_PRECONDITION, gh });
  }
  rt.stderr(`${formatMissingGh(gh)}\n`);
  return false;
}

export async function handlePreflight(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = parseStrictFlags(args, { json: { type: "boolean", default: false } });
  const report = await probePrMonitorCapabilities(rt.runner, rt.env);
  if (!report.ok) {
    if (flags.json) {
      emitJson(rt, report);
    }
    if (!report.gh.ok) {
      rt.stderr(`${formatMissingGh(report.gh)}\n`);
    }
    return EXIT_PRECONDITION;
  }
  if (flags.json) {
    emitJson(rt, report);
  } else {
    rt.stdout(`preflight: ok (transport=${report.transport})\n`);
  }
  for (const advisory of report.advisories) {
    rt.stderr(`${formatAdvisory(advisory)}\n`);
  }
  return 0;
}

export function requireRepoFlag(
  raw: unknown,
  subcommand: string,
  rt: CliRuntime,
): string | undefined {
  const repo = typeof raw === "string" ? raw.trim() : "";
  if (!isValidRepoName(repo)) {
    failUsage(rt, `${subcommand} requires a valid --repo <owner/name>`);
    return undefined;
  }
  return repo;
}

interface FailedLogsRequest {
  readonly repo: string;
  readonly runId?: number | undefined;
  readonly prNumber?: number | undefined;
  readonly jobId?: number | undefined;
  readonly tailLines: number;
  readonly maxArchiveBytes: number;
  readonly stripAnsi: boolean;
  readonly json: boolean;
}

async function parseFailedLogsRequest(
  args: readonly string[],
  rt: CliRuntime,
): Promise<FailedLogsRequest | undefined> {
  const flags = parseStrictFlags(args, {
    repo: { type: "string" },
    run: { type: "string" },
    pr: { type: "string" },
    job: { type: "string" },
    tail: { type: "string" },
    "no-strip-ansi": { type: "boolean", default: false },
    policy: { type: "string" },
    json: { type: "boolean", default: false },
  });
  const repo = requireRepoFlag(flags.repo, "failed-logs", rt);
  if (repo === undefined) {
    return undefined;
  }
  const hasRun = typeof flags.run === "string";
  const hasPr = typeof flags.pr === "string";
  if (hasRun === hasPr) {
    failUsage(rt, "failed-logs requires exactly one of --run <id> or --pr <n>");
    return undefined;
  }
  const runId = hasRun ? parsePositiveIntFlag(flags.run as string) : undefined;
  const prNumber = hasPr ? parsePositiveIntFlag(flags.pr as string) : undefined;
  if ((hasRun && runId === undefined) || (hasPr && prNumber === undefined)) {
    failUsage(rt, "failed-logs --run and --pr must be positive integers");
    return undefined;
  }
  const jobId = typeof flags.job === "string" ? parsePositiveIntFlag(flags.job) : undefined;
  if (typeof flags.job === "string" && jobId === undefined) {
    failUsage(rt, "failed-logs --job must be a positive integer");
    return undefined;
  }
  const policy = await loadPolicy(
    typeof flags.policy === "string" ? flags.policy : undefined,
    rt.policy,
  );
  const tailLines =
    typeof flags.tail === "string"
      ? parsePositiveIntFlag(flags.tail)
      : policy.logs.defaultTailLines;
  if (tailLines === undefined) {
    failUsage(rt, "failed-logs --tail must be a positive integer");
    return undefined;
  }
  return {
    repo,
    runId,
    prNumber,
    jobId,
    tailLines,
    maxArchiveBytes: policy.logs.maxArchiveBytes,
    stripAnsi: !flags["no-strip-ansi"] && policy.logs.stripAnsi,
    json: Boolean(flags.json),
  };
}

export async function handleFailedLogs(args: readonly string[], rt: CliRuntime): Promise<number> {
  const req = await parseFailedLogsRequest(args, rt);
  if (req === undefined || !(await requireGh(rt, req.json))) {
    return EXIT_PRECONDITION;
  }
  const runId =
    req.runId ?? (await rt.prRead.findLatestFailedRunId(req.repo, req.prNumber as number));
  if (runId === undefined) {
    rt.stderr(`pr-monitor: no failed workflow runs found for PR #${req.prNumber}\n`);
    return 1;
  }
  const jobs = await rt.prRead.listRunJobs(req.repo, runId);
  const targetJobs =
    req.jobId === undefined
      ? jobs.filter(
          (item) =>
            item.conclusion !== null && FAILED_CONCLUSIONS.has(item.conclusion.toLowerCase()),
        )
      : jobs.filter((item) => item.id === req.jobId);
  if (req.jobId !== undefined && targetJobs.length === 0) {
    rt.stderr(`pr-monitor: job ${req.jobId} not found in run ${runId}\n`);
    return 1;
  }
  if (targetJobs.length === 0) {
    if (req.json) {
      emitJson(rt, { repository: req.repo, runId, tailLines: req.tailLines, jobs: [] });
    } else {
      rt.stdout(`failed-logs: no failed jobs found in run ${runId}\n`);
    }
    return 0;
  }
  const archive = decodeLogArchive(
    await rt.logArchive.downloadRunLogsZip(req.repo, runId, req.maxArchiveBytes),
    req.maxArchiveBytes,
  );
  const excerpts = selectFailedLogEntries(
    archive,
    targetJobs.map((item) => item.name),
    { tailLines: req.tailLines, stripAnsi: req.stripAnsi },
  );
  if (req.json) {
    emitJson(rt, { repository: req.repo, runId, tailLines: req.tailLines, jobs: excerpts });
  } else {
    for (const excerpt of excerpts) {
      rt.stdout(
        `=== ${excerpt.entryName} (${excerpt.totalLines} lines) ===\n${excerpt.lines.join("\n")}\n`,
      );
    }
  }
  return 0;
}

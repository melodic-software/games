import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import { classifyEventListenFallback } from "@melodic-software/github-cli/src";

import type { CapabilityAdvisory, ProcessRunnerPort } from "../core/ports.ts";
import { createNodeProcessRunner } from "./process-exec.ts";

export { createNodeProcessRunner };
export const EXIT_PRECONDITION = 2;

const PROBE_TIMEOUT_MS = 8_000;
const VERSION_PATTERN = /(\d+(?:\.\d+)+)/;
const HAS_PATH_SEP = /[\\/]/;
const GH_INSTALL_HINT = "Install: https://cli.github.com/ (e.g. brew install gh or apt install gh)";
const EVENT_LISTEN_FALLBACK_HINT =
  "Install: upgrade GitHub CLI (`gh`) to a release supporting `gh event listen` and enroll in GitHub Event Streams.";

export type GhCapabilityCheck =
  | {
      readonly ok: true;
      readonly binary: "gh";
      readonly mode: "required_fail_fast";
      readonly resolvedPath: string;
      readonly version?: string | undefined;
    }
  | {
      readonly ok: false;
      readonly binary: "gh";
      readonly mode: "required_fail_fast";
      readonly exitCode: typeof EXIT_PRECONDITION;
      readonly reason: string;
      readonly installHint: string;
    };

export type EventListenCapabilityCheck =
  | { readonly ok: true; readonly mode: "preferred_graceful_degrade" }
  | {
      readonly ok: false;
      readonly mode: "preferred_graceful_degrade";
      readonly reason: string;
      readonly advisory: CapabilityAdvisory;
    };

export interface PreflightReport {
  readonly ok: boolean;
  readonly transport: "event-stream" | "etag-304-polling" | "unavailable";
  readonly gh: GhCapabilityCheck;
  readonly eventListen?: EventListenCapabilityCheck | undefined;
  readonly advisories: readonly CapabilityAdvisory[];
}

function canExecuteRegularFile(filePath: string): boolean {
  try {
    const stat = statSync(filePath);
    if (stat.isFile()) {
      accessSync(filePath, fsConstants.X_OK);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function locateBinary(name: string, pathEnv: string): string | undefined {
  if (HAS_PATH_SEP.test(name)) {
    return canExecuteRegularFile(name) ? name : undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  const folders = pathEnv.split(delimiter).filter(Boolean);
  for (const folder of folders) {
    for (const suffix of suffixes) {
      const fullPath = join(folder, `${name}${suffix}`);
      if (canExecuteRegularFile(fullPath)) {
        return fullPath;
      }
    }
  }
  return undefined;
}

export async function probeGhCapability(
  runner: ProcessRunnerPort = createNodeProcessRunner(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<GhCapabilityCheck> {
  const resolvedPath = locateBinary("gh", env.PATH ?? "");
  if (resolvedPath === undefined) {
    return {
      ok: false,
      binary: "gh",
      mode: "required_fail_fast",
      exitCode: EXIT_PRECONDITION,
      reason: "gh not found on PATH",
      installHint: GH_INSTALL_HINT,
    };
  }
  const outcome = await runner.run({
    command: resolvedPath,
    args: ["--version"],
    timeoutMs: PROBE_TIMEOUT_MS,
    env,
  });
  if (outcome.missingBinary || outcome.exitCode !== 0) {
    return {
      ok: false,
      binary: "gh",
      mode: "required_fail_fast",
      exitCode: EXIT_PRECONDITION,
      reason: outcome.stderr.trim() || outcome.stdout.trim() || `exit ${outcome.exitCode}`,
      installHint: GH_INSTALL_HINT,
    };
  }
  const version = VERSION_PATTERN.exec(`${outcome.stdout}\n${outcome.stderr}`)?.[1];
  return {
    ok: true,
    binary: "gh",
    mode: "required_fail_fast",
    resolvedPath,
    ...(version === undefined ? {} : { version }),
  };
}

export async function probeEventListenCapability(
  ghPath: string,
  runner: ProcessRunnerPort = createNodeProcessRunner(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<EventListenCapabilityCheck> {
  const outcome = await runner.run({
    command: ghPath,
    args: ["event", "listen", "--help"],
    timeoutMs: PROBE_TIMEOUT_MS,
    env,
  });
  if (!outcome.missingBinary && outcome.exitCode === 0) {
    return { ok: true, mode: "preferred_graceful_degrade" };
  }
  const detail = outcome.stderr.trim() || outcome.stdout.trim() || `exit ${outcome.exitCode ?? 1}`;
  const classified = classifyEventListenFallback(detail, outcome.exitCode ?? 1);
  const advisory: CapabilityAdvisory = classified.fallback
    ? classified.advisory
    : {
        code: "preferred_unavailable",
        preferred: "gh event listen",
        fallback: "etag-304-polling",
        reason: `gh event listen probe failed (${detail}).`,
        tradeOff:
          "Falls back to conditional ETag/304 polling at the configured interval, increasing change-detection latency.",
        installHint: EVENT_LISTEN_FALLBACK_HINT,
      };
  return { ok: false, mode: "preferred_graceful_degrade", reason: detail, advisory };
}

export async function probePrMonitorCapabilities(
  runner: ProcessRunnerPort = createNodeProcessRunner(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<PreflightReport> {
  const gh = await probeGhCapability(runner, env);
  if (!gh.ok) {
    return { ok: false, transport: "unavailable", gh, advisories: [] };
  }
  const eventListen = await probeEventListenCapability(gh.resolvedPath, runner, env);
  return eventListen.ok
    ? { ok: true, transport: "event-stream", gh, eventListen, advisories: [] }
    : {
        ok: true,
        transport: "etag-304-polling",
        gh,
        eventListen,
        advisories: [eventListen.advisory],
      };
}

export const formatMissingGh = (check: Extract<GhCapabilityCheck, { ok: false }>): string =>
  `Missing required dependency "gh": ${check.reason}\n${check.installHint}`;

export function formatAdvisory(advisory: CapabilityAdvisory): string {
  const hint = advisory.installHint.startsWith("Install:")
    ? advisory.installHint
    : `Install: ${advisory.installHint}`;
  return `advisory [${advisory.code}]: ${advisory.preferred} unavailable (${advisory.reason}); using ${advisory.fallback}. ${hint}`;
}

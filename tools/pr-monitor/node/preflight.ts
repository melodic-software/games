import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import {
  type CapabilityAdvisory,
  type CapabilityMode,
  EXIT_PRECONDITION,
  formatCapabilityAdvisory,
  formatMissingDependency,
  type ProbeResult,
  runPreflight,
} from "@melodic-software/command-runtime/preflight";
import { classifyEventListenFallback } from "@melodic-software/github-cli/src";

import type { ProcessRunnerPort } from "../core/ports.ts";
import { createNodeProcessRunner } from "./process-exec.ts";

export { createNodeProcessRunner, EXIT_PRECONDITION, formatCapabilityAdvisory as formatAdvisory };

const PROBE_TIMEOUT_MS = 8_000;
const VERSION_PATTERN = /(\d+(?:\.\d+)+)/;
const HAS_PATH_SEP = /[\\/]/;
const GH_PURPOSE = "GitHub CLI pull request inspection and monitoring";
const GH_INSTALL_HINT = "Install: https://cli.github.com/ (e.g. brew install gh or apt install gh)";
const EVENT_LISTEN_TRADEOFF =
  "Falls back to conditional ETag/304 polling at the configured interval, increasing change-detection latency.";
const EVENT_LISTEN_FALLBACK_HINT =
  "Install: upgrade GitHub CLI (`gh`) to a release supporting `gh event listen` and enroll in GitHub Event Streams.";

export type GhCapabilityCheck =
  | {
      readonly ok: true;
      readonly binary: "gh";
      readonly mode: Extract<CapabilityMode, "required_fail_fast">;
      readonly resolvedPath: string;
      readonly version?: string | undefined;
    }
  | {
      readonly ok: false;
      readonly binary: "gh";
      readonly mode: Extract<CapabilityMode, "required_fail_fast">;
      readonly exitCode: typeof EXIT_PRECONDITION;
      readonly reason: string;
      readonly installHint: string;
    };

export type EventListenCapabilityCheck =
  | { readonly ok: true; readonly mode: Extract<CapabilityMode, "preferred_graceful_degrade"> }
  | {
      readonly ok: false;
      readonly mode: Extract<CapabilityMode, "preferred_graceful_degrade">;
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
    if (!statSync(filePath).isFile()) {
      return false;
    }
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function locateBinary(name: string, pathEnv: string): string | undefined {
  if (HAS_PATH_SEP.test(name)) {
    return canExecuteRegularFile(name) ? name : undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const folder of pathEnv.split(delimiter).filter(Boolean)) {
    const found = suffixes.map((s) => join(folder, `${name}${s}`)).find(canExecuteRegularFile);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

async function probeGhVersion(
  runner: ProcessRunnerPort,
  env: Readonly<Record<string, string | undefined>>,
): Promise<ProbeResult> {
  const resolvedPath = locateBinary("gh", env.PATH ?? "");
  if (resolvedPath === undefined) {
    return { available: false, detail: "gh not found on PATH" };
  }
  const res = await runner.run({
    command: resolvedPath,
    args: ["--version"],
    timeoutMs: PROBE_TIMEOUT_MS,
    env,
  });
  if (res.missingBinary || res.exitCode !== 0) {
    return {
      available: false,
      detail: res.stderr.trim() || res.stdout.trim() || `exit ${res.exitCode}`,
    };
  }
  const version = VERSION_PATTERN.exec(`${res.stdout}\n${res.stderr}`)?.[1];
  return { available: true, resolvedPath, ...(version === undefined ? {} : { version }) };
}

export async function probeGhCapability(
  runner: ProcessRunnerPort = createNodeProcessRunner(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<GhCapabilityCheck> {
  const outcome = await runPreflight([
    {
      id: "gh",
      name: "gh",
      purpose: GH_PURPOSE,
      mode: "required_fail_fast",
      installHint: GH_INSTALL_HINT,
      probe: () => probeGhVersion(runner, env),
    },
  ]);
  const check = outcome.checks[0];
  return check?.status === "available"
    ? {
        ok: true,
        binary: "gh",
        mode: "required_fail_fast",
        resolvedPath: check.resolvedPath ?? "gh",
        ...(check.version === undefined ? {} : { version: check.version }),
      }
    : {
        ok: false,
        binary: "gh",
        mode: "required_fail_fast",
        exitCode: EXIT_PRECONDITION,
        reason: check?.status === "missing" ? check.failure.reason : "gh not found on PATH",
        installHint: GH_INSTALL_HINT,
      };
}

export async function probeEventListenCapability(
  ghPath: string,
  runner: ProcessRunnerPort = createNodeProcessRunner(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<EventListenCapabilityCheck> {
  let detail = "";
  let exitCode = 1;
  const outcome = await runPreflight([
    {
      id: "gh-event-listen",
      name: "gh event listen",
      purpose: "live GitHub Event Streams listener",
      mode: "preferred_graceful_degrade",
      fallback: "etag-304-polling",
      tradeOff: EVENT_LISTEN_TRADEOFF,
      installHint: EVENT_LISTEN_FALLBACK_HINT,
      probe: async () => {
        const res = await runner.run({
          command: ghPath,
          args: ["event", "listen", "--help"],
          timeoutMs: PROBE_TIMEOUT_MS,
          env,
        });
        if (!res.missingBinary && res.exitCode === 0) {
          return { available: true };
        }
        exitCode = res.exitCode ?? 1;
        detail = res.stderr.trim() || res.stdout.trim() || `exit ${exitCode}`;
        return { available: false, detail: `gh event listen probe failed (${detail}).` };
      },
    },
  ]);
  if (outcome.checks[0]?.status === "available") {
    return { ok: true, mode: "preferred_graceful_degrade" };
  }
  const classified = classifyEventListenFallback(detail, exitCode);
  const advisory = classified.fallback
    ? classified.advisory
    : (outcome.advisories[0] as CapabilityAdvisory);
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
  formatMissingDependency({
    id: "gh",
    name: check.binary,
    mode: check.mode,
    purpose: GH_PURPOSE,
    reason: check.reason,
    installHint: check.installHint,
    exitCode: check.exitCode,
  });

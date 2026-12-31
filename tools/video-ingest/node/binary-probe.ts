import { accessSync, constants as fsConstants } from "node:fs";
import { delimiter, join } from "node:path";

import type { BinaryProbePort, BinaryProbeResult, ProcessRunnerPort } from "../core/ports.ts";
import { createProcessRunner } from "./process-runner.ts";

const VERSION_RE = /(\d+(?:\.\d+)+)/;
const PROBE_TIMEOUT_MS = 10_000;

export function compareVersions(actual: string, minimum: string): number {
  const left = actual.split(".").map((p) => Number.parseInt(p, 10) || 0);
  const right = minimum.split(".").map((p) => Number.parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const [a, b] = [left[i] ?? 0, right[i] ?? 0];
    if (a !== b) {
      return a > b ? 1 : -1;
    }
  }
  return 0;
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function locateOnPath(binary: string, pathEnv: string): string | undefined {
  if (binary.includes("/") || binary.includes("\\")) {
    return isExecutable(binary) ? binary : undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const dir of pathEnv.split(delimiter).filter(Boolean)) {
    const hit = suffixes.map((s) => join(dir, `${binary}${s}`)).find(isExecutable);
    if (hit !== undefined) {
      return hit;
    }
  }
  return undefined;
}

export function createNodeBinaryProbe(
  runner: ProcessRunnerPort = createProcessRunner(),
  env: NodeJS.ProcessEnv = process.env,
): BinaryProbePort {
  const locate = async (binary: string): Promise<string | undefined> =>
    locateOnPath(binary, env.PATH ?? "");
  const runVersionCheck = async (
    binary: string,
    args: readonly string[],
    pattern = VERSION_RE,
  ): Promise<BinaryProbeResult> => {
    const resolvedPath = await locate(binary);
    if (!resolvedPath) {
      return { found: false, detail: `${binary} not found on PATH` };
    }
    const out = await runner.run({ command: resolvedPath, args, timeoutMs: PROBE_TIMEOUT_MS });
    if (out.missingBinary || out.exitCode !== 0) {
      return {
        found: false,
        resolvedPath,
        detail: out.stderr.trim() || out.stdout.trim() || `exit ${out.exitCode}`,
      };
    }
    const match = pattern.exec(`${out.stdout}\n${out.stderr}`);
    const version = match?.[1] ?? match?.[0];
    return version === undefined
      ? { found: true, resolvedPath }
      : { found: true, resolvedPath, version };
  };
  return { locate, runVersionCheck };
}

import { stat } from "node:fs/promises";

import {
  ALLOWED_AUTOCRLF_VALUE,
  ALLOWED_EOL_VALUE,
  UNC_OR_DEVICE_PREFIX_PATTERN,
} from "../core/git-policy-constants.ts";
import type { ExecPort } from "./exec.ts";

export interface TrustedGitLineEndingDefaults {
  readonly autocrlf?: "true" | "false" | "input";
  readonly eol?: "lf" | "crlf" | "native";
  readonly excludesFile?: string;
  readonly attributesFile?: string;
}

async function readTrustedGitKey(
  exec: ExecPort,
  key: string,
  timeoutMs: number,
): Promise<string | undefined> {
  for (const scope of ["--global", "--system"] as const) {
    const res = await exec.execFile("git", ["config", scope, "--includes", "--get", key], {
      timeoutMs,
    });
    if (res.exitCode === 0 && !res.timedOut && !(res.truncated ?? false)) {
      const value = res.stdout.trim().toLowerCase();
      if (value !== "") {
        return value;
      }
    }
  }
  return undefined;
}

async function validateTrustedGitPathValue(rawStdout: string): Promise<string | undefined> {
  const value = rawStdout.replace(/[\r\n]+$/, "");
  if (/[\r\n\0]/.test(value)) {
    return undefined;
  }
  if (value === "") {
    return "";
  }
  if (UNC_OR_DEVICE_PREFIX_PATTERN.test(value)) {
    return undefined;
  }
  try {
    return (await stat(value)).isFile() ? value : undefined;
  } catch {
    return undefined;
  }
}

async function readTrustedGitPathKey(
  exec: ExecPort,
  key: string,
  timeoutMs: number,
): Promise<string | undefined> {
  for (const scope of ["--global", "--system"] as const) {
    const res = await exec.execFile(
      "git",
      ["config", scope, "--includes", "--type=path", "--get", key],
      { timeoutMs },
    );
    if (res.exitCode === 0 && !res.timedOut && !(res.truncated ?? false)) {
      return await validateTrustedGitPathValue(res.stdout);
    }
  }
  return undefined;
}

export async function readTrustedGitLineEndingDefaults(
  exec: ExecPort,
  timeoutMs: number,
): Promise<TrustedGitLineEndingDefaults> {
  const [rawAutocrlf, rawEol, excludesFile, attributesFile] = await Promise.all([
    readTrustedGitKey(exec, "core.autocrlf", timeoutMs),
    readTrustedGitKey(exec, "core.eol", timeoutMs),
    readTrustedGitPathKey(exec, "core.excludesFile", timeoutMs),
    readTrustedGitPathKey(exec, "core.attributesFile", timeoutMs),
  ]);
  const autocrlf =
    rawAutocrlf !== undefined && ALLOWED_AUTOCRLF_VALUE.test(rawAutocrlf)
      ? (rawAutocrlf as "true" | "false" | "input")
      : undefined;
  const eol =
    rawEol !== undefined && ALLOWED_EOL_VALUE.test(rawEol)
      ? (rawEol as "lf" | "crlf" | "native")
      : undefined;
  return {
    ...(autocrlf === undefined ? {} : { autocrlf }),
    ...(eol === undefined ? {} : { eol }),
    ...(excludesFile === undefined ? {} : { excludesFile }),
    ...(attributesFile === undefined ? {} : { attributesFile }),
  };
}

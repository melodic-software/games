import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { defaultTrustedPolicy, parseTrustedPolicy } from "../core/config-merge.ts";
import type { ConfigWarning, TrustedPolicy } from "../core/ports.ts";

export function resolveTrustedConfigPath(
  env: Readonly<Record<string, string | undefined>>,
  explicitPath?: string,
): string {
  if (explicitPath !== undefined) {
    return explicitPath;
  }
  const xdgConfig = env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfig && xdgConfig.length > 0 ? xdgConfig : join(homedir(), ".config");
  return join(baseDir, "agent-runner", "config.json");
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

export async function loadTrustedPolicyFile(
  env: Readonly<Record<string, string | undefined>>,
  explicitPath?: string,
): Promise<TrustedPolicy> {
  const filePath = resolveTrustedConfigPath(env, explicitPath);
  try {
    const raw = await readFile(filePath, "utf8");
    return parseTrustedPolicy(JSON.parse(raw));
  } catch (error) {
    if (explicitPath === undefined && isNotFoundError(error)) {
      return defaultTrustedPolicy();
    }
    throw error;
  }
}

export interface RepoConfigLoadResult {
  readonly raw: unknown;
  readonly warning?: ConfigWarning | undefined;
}

export async function loadUntrustedRepoConfigFile(cwd: string): Promise<RepoConfigLoadResult> {
  const filePath = join(cwd, ".agent-runner.json");
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (isNotFoundError(error)) {
      return { raw: undefined };
    }
    return {
      raw: undefined,
      warning: {
        code: "invalid_repo_value",
        key: ".agent-runner.json",
        message: "unable to read repo-local .agent-runner.json; ignored",
      },
    };
  }
  try {
    return { raw: JSON.parse(text) };
  } catch {
    return {
      raw: undefined,
      warning: {
        code: "invalid_repo_value",
        key: ".agent-runner.json",
        message: "repo-local .agent-runner.json is malformed JSON; ignored",
      },
    };
  }
}

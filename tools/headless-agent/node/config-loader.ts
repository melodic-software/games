import { constants as fsConstants } from "node:fs";
import { lstat, open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

import {
  defaultTrustedPolicy,
  PreconditionError,
  parseTrustedPolicy,
} from "../core/config-merge.ts";
import type { ConfigWarning, TrustedPolicy } from "../core/ports.ts";
import { isPathInsideWorkspace } from "./path-safety.ts";

export const MAX_REPO_CONFIG_BYTES = 65_536;

export function resolveTrustedConfigPath(
  env: Readonly<Record<string, string | undefined>>,
  explicitPath?: string,
): string {
  if (explicitPath !== undefined) {
    return explicitPath;
  }
  const xdgConfig = env.XDG_CONFIG_HOME?.trim();
  const baseDir =
    xdgConfig !== undefined && xdgConfig.length > 0 && isAbsolute(xdgConfig)
      ? xdgConfig
      : join(homedir(), ".config");
  return join(baseDir, "headless-agent", "config.json");
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { readonly code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export async function loadTrustedPolicyFile(
  env: Readonly<Record<string, string | undefined>>,
  explicitPath?: string,
  workspaceTrustRoot?: string,
): Promise<TrustedPolicy> {
  const filePath = resolveTrustedConfigPath(env, explicitPath);
  if (
    explicitPath === undefined &&
    workspaceTrustRoot !== undefined &&
    isPathInsideWorkspace(workspaceTrustRoot, filePath)
  ) {
    throw new PreconditionError(
      `implicit trusted config "${filePath}" resolves inside untrusted workspace "${workspaceTrustRoot}"; fix XDG_CONFIG_HOME or pass --config explicitly`,
    );
  }
  try {
    const raw = await readFile(filePath, "utf8");
    return parseTrustedPolicy(JSON.parse(raw));
  } catch (error) {
    if (explicitPath === undefined && errorCode(error) === "ENOENT") {
      return defaultTrustedPolicy();
    }
    if (error instanceof PreconditionError) {
      throw error;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new PreconditionError(`failed to load trusted config "${filePath}": ${detail}`, {
      cause: error,
    });
  }
}

export interface RepoConfigLoadResult {
  readonly raw: unknown;
  readonly warning?: ConfigWarning | undefined;
}

const repoWarning = (code: ConfigWarning["code"], message: string): RepoConfigLoadResult => ({
  raw: undefined,
  warning: { code, key: ".headless-agent.json", message },
});

async function readSafeRepoText(filePath: string): Promise<string | RepoConfigLoadResult> {
  let meta: Awaited<ReturnType<typeof lstat>>;
  try {
    meta = await lstat(filePath);
  } catch (error) {
    return errorCode(error) === "ENOENT"
      ? { raw: undefined }
      : repoWarning(
          "invalid_repo_value",
          "unable to inspect repo-local .headless-agent.json; ignored",
        );
  }
  if (meta.isSymbolicLink()) {
    return repoWarning(
      "blocked_privileged_key",
      "repo-local .headless-agent.json symlink rejected by trust boundary",
    );
  }
  if (!meta.isFile()) {
    return repoWarning(
      "blocked_privileged_key",
      "repo-local .headless-agent.json must be a regular file; rejected",
    );
  }
  const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(filePath, openFlags);
  } catch (error) {
    return errorCode(error) === "ELOOP"
      ? repoWarning(
          "blocked_privileged_key",
          "repo-local .headless-agent.json symlink rejected by trust boundary",
        )
      : repoWarning(
          "invalid_repo_value",
          "unable to open repo-local .headless-agent.json; ignored",
        );
  }
  try {
    const fileStat = await handle.stat();
    if (!fileStat.isFile()) {
      return repoWarning(
        "blocked_privileged_key",
        "repo-local .headless-agent.json must be a regular file; rejected",
      );
    }
    if (fileStat.size > MAX_REPO_CONFIG_BYTES) {
      return repoWarning(
        "invalid_repo_value",
        `repo-local .headless-agent.json exceeds ${MAX_REPO_CONFIG_BYTES} bytes; ignored`,
      );
    }
    return await handle.readFile({ encoding: "utf8" });
  } finally {
    await handle.close();
  }
}

export async function loadUntrustedRepoConfigFile(cwd: string): Promise<RepoConfigLoadResult> {
  const loaded = await readSafeRepoText(join(cwd, ".headless-agent.json"));
  if (typeof loaded !== "string") {
    return loaded;
  }
  try {
    return { raw: JSON.parse(loaded) };
  } catch {
    return repoWarning(
      "invalid_repo_value",
      "repo-local .headless-agent.json is malformed JSON; ignored",
    );
  }
}

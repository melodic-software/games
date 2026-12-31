import type { Stats } from "node:fs";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

import { sanitizeCrossUserGitConfig } from "../core/git-config-policy.ts";
import {
  BARE_CANDIDATE_PATTERN,
  MAX_CONFIG_BYTES,
  MAX_POINTER_BYTES,
  PARENT_TRAVERSAL_PATTERN,
  UNC_OR_DEVICE_PREFIX_PATTERN,
} from "../core/git-policy-constants.ts";
import type { RepoLocation } from "../core/porcelain.ts";
import type { ExecPort } from "./exec.ts";
import { localBareCheckoutScope } from "./git-discovery.ts";

export interface ValidatedCrossUserRepo {
  readonly safe: true;
  readonly safeDir: string;
  readonly gitDir: string;
  readonly commonDir: string;
  readonly sanitizedConfig: string;
  readonly sanitizedWorktreeConfig?: string;
}

export async function safeLstat(targetPath: string): Promise<Stats | undefined> {
  try {
    return await lstat(targetPath);
  } catch {
    return undefined;
  }
}

export async function hasReftableDir(commonDir: string, gitDir: string): Promise<boolean> {
  return (
    (await safeLstat(join(commonDir, "reftable"))) !== undefined ||
    (await safeLstat(join(gitDir, "reftable"))) !== undefined
  );
}

async function readAndSanitizeConfigFile(
  filePath: string,
  required: boolean,
): Promise<{ readonly ok: true; readonly sanitized?: string } | { readonly ok: false }> {
  const st = await safeLstat(filePath);
  if (st === undefined) {
    return required ? { ok: false } : { ok: true };
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_CONFIG_BYTES) {
    return { ok: false };
  }
  try {
    const content = await readFile(filePath, "utf8");
    const sanitized = sanitizeCrossUserGitConfig(content);
    return sanitized === undefined ? { ok: false } : { ok: true, sanitized };
  } catch {
    return { ok: false };
  }
}

async function readSmallPointerFile(filePath: string): Promise<string | undefined> {
  const st = await safeLstat(filePath);
  if (st === undefined || st.isSymbolicLink() || !st.isFile() || st.size > MAX_POINTER_BYTES) {
    return undefined;
  }
  try {
    const content = await readFile(filePath, "utf8");
    return content.includes("\0") ? undefined : content.trim();
  } catch {
    return undefined;
  }
}

async function resolveWorktreeGitDirs(
  repoPath: string,
): Promise<
  | { readonly ok: true; readonly gitDir: string; readonly commonDir: string }
  | { readonly ok: false }
> {
  const rawPointer = await readSmallPointerFile(join(repoPath, ".git"));
  if (rawPointer === undefined || /[\r\n]/.test(rawPointer)) {
    return { ok: false };
  }
  const match = /^gitdir:\s*(.+)$/.exec(rawPointer);
  const rawTarget = match?.[1]?.trim();
  if (
    rawTarget === undefined ||
    rawTarget === "" ||
    UNC_OR_DEVICE_PREFIX_PATTERN.test(rawTarget) ||
    PARENT_TRAVERSAL_PATTERN.test(rawTarget)
  ) {
    return { ok: false };
  }
  const gitDir = resolve(repoPath, rawTarget);
  if (UNC_OR_DEVICE_PREFIX_PATTERN.test(gitDir)) {
    return { ok: false };
  }
  const gitDirStat = await safeLstat(gitDir);
  if (gitDirStat === undefined || gitDirStat.isSymbolicLink() || !gitDirStat.isDirectory()) {
    return { ok: false };
  }
  const commonFile = join(gitDir, "commondir");
  const commonStat = await safeLstat(commonFile);
  if (commonStat === undefined) {
    return { ok: true, gitDir, commonDir: gitDir };
  }
  const rawCommon = await readSmallPointerFile(commonFile);
  if (rawCommon === undefined || rawCommon === "" || /[\r\n]/.test(rawCommon)) {
    return { ok: false };
  }
  const commonDir = resolve(gitDir, rawCommon);
  const commonPrefix = commonDir.endsWith(sep) ? commonDir : `${commonDir}${sep}`;
  if (!gitDir.startsWith(commonPrefix)) {
    return { ok: false };
  }
  const commonDirStat = await safeLstat(commonDir);
  if (
    commonDirStat === undefined ||
    commonDirStat.isSymbolicLink() ||
    !commonDirStat.isDirectory()
  ) {
    return { ok: false };
  }
  return { ok: true, gitDir, commonDir };
}

async function resolveSafeDirectoryRealpath(repoPath: string): Promise<string | undefined> {
  try {
    const physical = await realpath(repoPath);
    const normalized = physical.replaceAll("\\", "/").replace(/(?<!\/)\/+$/, "");
    return normalized === "" ? "/" : normalized;
  } catch {
    return undefined;
  }
}

async function validateDirectoryGitRepo(
  safeDir: string,
  gitPath: string,
): Promise<ValidatedCrossUserRepo | { readonly safe: false }> {
  if ((await safeLstat(join(gitPath, "commondir"))) !== undefined) {
    return { safe: false };
  }
  const mainCfg = await readAndSanitizeConfigFile(join(gitPath, "config"), true);
  const wtCfg = await readAndSanitizeConfigFile(join(gitPath, "config.worktree"), false);
  if (!mainCfg.ok || mainCfg.sanitized === undefined || !wtCfg.ok) {
    return { safe: false };
  }
  return {
    safe: true,
    safeDir,
    gitDir: gitPath,
    commonDir: gitPath,
    sanitizedConfig: mainCfg.sanitized,
    ...(wtCfg.sanitized === undefined ? {} : { sanitizedWorktreeConfig: wtCfg.sanitized }),
  };
}

async function validateLinkedWorktreeRepo(
  repoPath: string,
  safeDir: string,
): Promise<ValidatedCrossUserRepo | { readonly safe: false }> {
  const resolved = await resolveWorktreeGitDirs(repoPath);
  if (!resolved.ok) {
    return { safe: false };
  }
  const hasSeparateCommon = resolved.commonDir !== resolved.gitDir;
  if (hasSeparateCommon && (await hasReftableDir(resolved.commonDir, resolved.gitDir))) {
    return { safe: false };
  }
  const commonCfg = await readAndSanitizeConfigFile(join(resolved.commonDir, "config"), true);
  const gitCfg = hasSeparateCommon
    ? await readAndSanitizeConfigFile(join(resolved.gitDir, "config"), false)
    : { ok: true as const };
  const wtCfg = await readAndSanitizeConfigFile(join(resolved.gitDir, "config.worktree"), false);
  if (!commonCfg.ok || commonCfg.sanitized === undefined || !gitCfg.ok || !wtCfg.ok) {
    return { safe: false };
  }
  return {
    safe: true,
    safeDir,
    gitDir: resolved.gitDir,
    commonDir: resolved.commonDir,
    sanitizedConfig: commonCfg.sanitized,
    ...(wtCfg.sanitized === undefined ? {} : { sanitizedWorktreeConfig: wtCfg.sanitized }),
  };
}

export async function checkLocalCrossUserRepoSafety(
  repoPath: string,
): Promise<ValidatedCrossUserRepo | { readonly safe: false }> {
  const safeDir = await resolveSafeDirectoryRealpath(repoPath);
  if (safeDir === undefined) {
    return { safe: false };
  }
  const gitPath = join(repoPath, ".git");
  const gitStat = await safeLstat(gitPath);
  if (gitStat === undefined || gitStat.isSymbolicLink()) {
    return { safe: false };
  }
  if (gitStat.isDirectory()) {
    return await validateDirectoryGitRepo(safeDir, gitPath);
  }
  if (!gitStat.isFile()) {
    return { safe: false };
  }
  return await validateLinkedWorktreeRepo(repoPath, safeDir);
}

export async function crossUserBareCheckoutScope(
  item: RepoLocation,
  safety: ValidatedCrossUserRepo,
  privateGit: { readonly env: Readonly<Record<string, string>>; readonly safeDir: string },
  exec: ExecPort,
  timeoutMs: number,
): Promise<string | undefined> {
  const linked = safety.gitDir !== safety.commonDir;
  const candidate =
    (!linked && BARE_CANDIDATE_PATTERN.test(safety.sanitizedConfig)) ||
    BARE_CANDIDATE_PATTERN.test(safety.sanitizedWorktreeConfig ?? "");
  if (!candidate) {
    return undefined;
  }
  const scope = await localBareCheckoutScope(item, exec, timeoutMs, privateGit);
  return scope !== undefined && (!linked || scope === "worktree") ? scope : undefined;
}

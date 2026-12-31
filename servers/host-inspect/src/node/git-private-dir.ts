import { chmod, copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";

import {
  MAX_CONFIG_BYTES,
  MAX_PACKED_REFS_BYTES,
  MAX_POINTER_BYTES,
  MAX_SHALLOW_BYTES,
} from "../core/git-policy-constants.ts";
import { type ExecPort, nodeExecPort } from "./exec.ts";
import { hasReftableDir, safeLstat, type ValidatedCrossUserRepo } from "./git-cross-user.ts";
import type { TrustedGitLineEndingDefaults } from "./git-trusted-defaults.ts";
import { applyWindowsPrivateAcl } from "./git-windows-acl.ts";

export interface PrivateCrossUserOptions {
  readonly exec?: ExecPort | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly trustedDefaults?: TrustedGitLineEndingDefaults | undefined;
}

export interface PrivateGitEnv {
  readonly env: Readonly<Record<string, string>>;
  readonly safeDir: string;
}

async function linkOptionalSubdir(
  source: string,
  dest: string,
  required: boolean,
): Promise<boolean> {
  const st = await safeLstat(source);
  if (st === undefined) {
    return !required;
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    return false;
  }
  await symlink(source, dest, process.platform === "win32" ? "junction" : "dir");
  return true;
}

async function copyOptionalRegularFile(
  source: string,
  dest: string,
  maxBytes: number,
): Promise<boolean> {
  const st = await safeLstat(source);
  if (st === undefined) {
    return true;
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) {
    return false;
  }
  await copyFile(source, dest);
  return true;
}

async function copyOptionalInfoFiles(commonDir: string, privDir: string): Promise<boolean> {
  const infoDir = join(commonDir, "info");
  const infoStat = await safeLstat(infoDir);
  if (infoStat === undefined) {
    return true;
  }
  if (infoStat.isSymbolicLink() || !infoStat.isDirectory()) {
    return false;
  }
  const privInfo = join(privDir, "info");
  for (const name of ["exclude", "attributes"] as const) {
    const src = join(infoDir, name);
    const st = await safeLstat(src);
    if (st === undefined) {
      continue;
    }
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_CONFIG_BYTES) {
      return false;
    }
    await mkdir(privInfo, { recursive: true });
    await copyFile(src, join(privInfo, name));
  }
  return true;
}

async function hasSafeObjectsDir(commonDir: string): Promise<boolean> {
  const objectsDir = join(commonDir, "objects");
  const objStat = await safeLstat(objectsDir);
  if (objStat === undefined || objStat.isSymbolicLink() || !objStat.isDirectory()) {
    return false;
  }
  const infoDir = join(objectsDir, "info");
  const infoStat = await safeLstat(infoDir);
  if (infoStat === undefined) {
    return true;
  }
  if (infoStat.isSymbolicLink() || !infoStat.isDirectory()) {
    return false;
  }
  return (await safeLstat(join(infoDir, "alternates"))) === undefined;
}

function formatTrustedDefaultsPrefix(defaults?: TrustedGitLineEndingDefaults): string {
  const lines: string[] = [];
  if (defaults?.autocrlf !== undefined) {
    lines.push(`\tautocrlf = ${defaults.autocrlf}`);
  }
  if (defaults?.eol !== undefined) {
    lines.push(`\teol = ${defaults.eol}`);
  }
  return lines.length === 0 ? "" : `[core]\n${lines.join("\n")}\n`;
}

async function populatePrivateGitDir(
  validated: ValidatedCrossUserRepo,
  privDir: string,
  trustedDefaults?: TrustedGitLineEndingDefaults,
): Promise<boolean> {
  const configBody = `${formatTrustedDefaultsPrefix(trustedDefaults)}${validated.sanitizedConfig}`;
  await writeFile(join(privDir, "config"), configBody, "utf8");
  if (validated.sanitizedWorktreeConfig !== undefined) {
    await writeFile(join(privDir, "config.worktree"), validated.sanitizedWorktreeConfig, "utf8");
  }
  await copyFile(join(validated.gitDir, "HEAD"), join(privDir, "HEAD"));

  const packedOk = await copyOptionalRegularFile(
    join(validated.commonDir, "packed-refs"),
    join(privDir, "packed-refs"),
    MAX_PACKED_REFS_BYTES,
  );
  const shallowOk = await copyOptionalRegularFile(
    join(validated.commonDir, "shallow"),
    join(privDir, "shallow"),
    MAX_SHALLOW_BYTES,
  );
  const infoOk = await copyOptionalInfoFiles(validated.commonDir, privDir);
  const refsOk = await linkOptionalSubdir(
    join(validated.commonDir, "refs"),
    join(privDir, "refs"),
    true,
  );
  if (
    validated.gitDir !== validated.commonDir &&
    (await hasReftableDir(validated.commonDir, validated.gitDir))
  ) {
    return false;
  }
  const reftableOk = await linkOptionalSubdir(
    join(validated.commonDir, "reftable"),
    join(privDir, "reftable"),
    false,
  );
  const wtsOk = await linkOptionalSubdir(
    join(validated.commonDir, "worktrees"),
    join(privDir, "worktrees"),
    false,
  );
  return packedOk && shallowOk && infoOk && refsOk && reftableOk && wtsOk;
}

async function createAndPopulatePrivateDir(
  validated: ValidatedCrossUserRepo,
  options?: PrivateCrossUserOptions,
): Promise<string | undefined> {
  const exec = options?.exec ?? nodeExecPort;
  const env = options?.env ?? process.env;
  let privDir: string | undefined;
  try {
    privDir = await mkdtemp(join(os.tmpdir(), "host-inspect-git-"));
    if (process.platform === "win32") {
      if (!(await applyWindowsPrivateAcl(privDir, exec, env))) {
        await rm(privDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
        return undefined;
      }
    } else {
      await chmod(privDir, 0o700);
    }
    if (!(await populatePrivateGitDir(validated, privDir, options?.trustedDefaults))) {
      await rm(privDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
      return undefined;
    }
    return privDir;
  } catch {
    if (privDir !== undefined) {
      await rm(privDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    }
    return undefined;
  }
}

export async function withPrivateCrossUserGitDir<T>(
  validated: ValidatedCrossUserRepo,
  run: (ctx: PrivateGitEnv) => Promise<T>,
  options?: PrivateCrossUserOptions,
): Promise<T | undefined> {
  const headStat = await safeLstat(join(validated.gitDir, "HEAD"));
  if (
    headStat === undefined ||
    headStat.isSymbolicLink() ||
    !headStat.isFile() ||
    headStat.size > MAX_POINTER_BYTES ||
    !(await hasSafeObjectsDir(validated.commonDir))
  ) {
    return undefined;
  }

  const indexSource = join(validated.gitDir, "index");
  const indexStat = await safeLstat(indexSource);
  if (indexStat !== undefined && (indexStat.isSymbolicLink() || !indexStat.isFile())) {
    return undefined;
  }

  const privDir = await createAndPopulatePrivateDir(validated, options);
  if (privDir === undefined) {
    return undefined;
  }

  try {
    const nullDevice = process.platform === "win32" ? "NUL" : "/dev/null";
    const env: Record<string, string> = {
      GIT_NO_LAZY_FETCH: "1",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: nullDevice,
      GIT_DIR: privDir,
      GIT_OBJECT_DIRECTORY: join(validated.commonDir, "objects"),
      GIT_INDEX_FILE: indexStat === undefined ? join(privDir, "index") : indexSource,
    };
    return await run({ env, safeDir: validated.safeDir });
  } finally {
    await rm(privDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

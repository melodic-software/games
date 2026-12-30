import { accessSync, constants as fsConstants, lstatSync, realpathSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { PreconditionError } from "../core/invocation.ts";

const BARE_NAME_RE = /^[A-Za-z0-9._-]+$/;
const DEFAULT_WIN32_PATHEXT = [".exe", ".cmd", ".bat", ".com"] as const;

export function isExistingDirectory(dirPath: string): boolean {
  try {
    return statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

export function assertExistingDirectory(dirPath: string, flagName = "--cwd"): void {
  if (!isExistingDirectory(dirPath)) {
    throw new PreconditionError(`${flagName} "${dirPath}" does not exist or is not a directory`);
  }
}

export function isRegularExecutable(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      return false;
    }
    if (platform !== "win32") {
      accessSync(filePath, fsConstants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function tryRealpath(targetPath: string): string {
  try {
    return realpathSync(targetPath);
  } catch {
    return resolve(targetPath);
  }
}

function hasGitMarker(dirPath: string): boolean {
  try {
    lstatSync(join(dirPath, ".git"));
    return true;
  } catch {
    return false;
  }
}

export function resolveWorkspaceTrustRoot(cwd: string): string {
  const start = tryRealpath(resolve(cwd));
  let current = start;
  let outermostGitRoot: string | undefined;
  for (;;) {
    if (hasGitMarker(current)) {
      outermostGitRoot = current;
    }
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return outermostGitRoot ?? start;
}

function isLexicallyInside(rootDir: string, candidatePath: string): boolean {
  const rel = relative(rootDir, candidatePath);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

export function isPathInsideWorkspace(workspaceDir: string, candidatePath: string): boolean {
  const lexRoot = resolve(workspaceDir);
  const lexCandidate = resolve(candidatePath);
  if (isLexicallyInside(lexRoot, lexCandidate)) {
    return true;
  }
  const realRoot = tryRealpath(lexRoot);
  const realCandidate = tryRealpath(lexCandidate);
  return (
    isLexicallyInside(realRoot, realCandidate) ||
    isLexicallyInside(realRoot, lexCandidate) ||
    isLexicallyInside(lexRoot, realCandidate)
  );
}

export function sanitizePath(rawPath: string, workspaceDir?: string): string {
  const safe: string[] = [];
  for (const entry of rawPath.split(delimiter)) {
    if (entry.length === 0 || !isAbsolute(entry)) {
      continue;
    }
    if (workspaceDir !== undefined && isPathInsideWorkspace(workspaceDir, entry)) {
      continue;
    }
    safe.push(entry);
  }
  return safe.join(delimiter);
}

export function sanitizeEnvWithPath(
  baseEnv: Readonly<Record<string, string | undefined>>,
  workspaceDir?: string,
): Readonly<Record<string, string | undefined>> {
  const rawPath = baseEnv.PATH ?? baseEnv.Path ?? "";
  const safePath = sanitizePath(rawPath, workspaceDir);
  const updated: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (key.toUpperCase() === "PATH") {
      continue;
    }
    updated[key] = value;
  }
  updated.PATH = safePath;
  return updated;
}

export function resolveExecutableSuffixes(
  platform: NodeJS.Platform = process.platform,
  pathExt?: string,
): readonly string[] {
  if (platform !== "win32") {
    return [""];
  }
  const parsed = (pathExt ?? "")
    .split(";")
    .map((ext) => ext.trim().toLowerCase())
    .filter((ext) => ext.startsWith(".") && ext.length > 1);
  const ordered = new Set<string>(parsed.length > 0 ? parsed : DEFAULT_WIN32_PATHEXT);
  return [...ordered, ""];
}

export interface LocateBinaryOptions {
  readonly platform?: NodeJS.Platform | undefined;
  readonly pathExt?: string | undefined;
}

function findExecutableInFolder(
  folder: string,
  binaryName: string,
  suffixes: readonly string[],
  platform: NodeJS.Platform,
  workspaceDir?: string,
): string | undefined {
  for (const suffix of suffixes) {
    const candidate = join(folder, `${binaryName}${suffix}`);
    if (!isRegularExecutable(candidate, platform)) {
      continue;
    }
    if (workspaceDir !== undefined && isPathInsideWorkspace(workspaceDir, candidate)) {
      continue;
    }
    return candidate;
  }
  return undefined;
}

export function locateSafeBinary(
  binaryName: string,
  pathEnv: string,
  workspaceDir?: string,
  options: LocateBinaryOptions = {},
): string | undefined {
  if (!BARE_NAME_RE.test(binaryName) || binaryName === "." || binaryName === "..") {
    return undefined;
  }
  const platform = options.platform ?? process.platform;
  const suffixes = resolveExecutableSuffixes(platform, options.pathExt);
  const safePath = sanitizePath(pathEnv, workspaceDir);
  if (safePath.length === 0) {
    return undefined;
  }
  for (const folder of safePath.split(delimiter)) {
    const match = findExecutableInFolder(folder, binaryName, suffixes, platform, workspaceDir);
    if (match !== undefined) {
      return match;
    }
  }
  return undefined;
}

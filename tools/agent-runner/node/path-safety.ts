import { accessSync, constants as fsConstants, realpathSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";

const BARE_NAME_RE = /^[A-Za-z0-9._-]+$/;

export function isRegularExecutable(filePath: string): boolean {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      return false;
    }
    if (process.platform !== "win32") {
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

function findExecutableInFolder(
  folder: string,
  binaryName: string,
  suffixes: readonly string[],
  workspaceDir?: string,
): string | undefined {
  for (const suffix of suffixes) {
    const candidate = join(folder, `${binaryName}${suffix}`);
    if (!isRegularExecutable(candidate)) {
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
): string | undefined {
  if (!BARE_NAME_RE.test(binaryName) || binaryName === "." || binaryName === "..") {
    return undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  const safePath = sanitizePath(pathEnv, workspaceDir);
  if (safePath.length === 0) {
    return undefined;
  }
  for (const folder of safePath.split(delimiter)) {
    const match = findExecutableInFolder(folder, binaryName, suffixes, workspaceDir);
    if (match !== undefined) {
      return match;
    }
  }
  return undefined;
}

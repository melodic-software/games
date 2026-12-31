import { randomBytes } from "node:crypto";
import { mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import { ConfigError } from "../../kernel/config/model.ts";
import { isInside } from "../../kernel/session/path-guard.ts";

export interface ResolvedProjectRoot {
  readonly path: string;
  readonly real: boolean;
}

export interface ProjectFenceVerdict {
  readonly allowed: boolean;
  readonly projectDir: string;
}

const STATE_APP_DIR = "sql-server-mcp";
export const RELOAD_STATE_FILE = "reload-state.json";

export interface ResolveStateDirOptions {
  readonly stateDir?: string | undefined;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly platform?: NodeJS.Platform | string;
  readonly home?: string | undefined;
}

export function errorDetail(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const code = (error as { readonly code?: unknown }).code;
    if (typeof code === "string") {
      return code;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

export function replaceFile(
  file: string,
  temp: string,
  bytes: string | NodeJS.ArrayBufferView,
  mode: number,
): void {
  writeFileSync(temp, bytes, { flag: "wx", mode });
  try {
    renameSync(temp, file);
  } catch (error: unknown) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function realpath(path: string, failure: string): string {
  try {
    return realpathSync.native(path);
  } catch (error: unknown) {
    throw new ConfigError(`${failure}: ${errorDetail(error)}`);
  }
}

export function resolveConfig(configPath: unknown, projectDir: string): string {
  if (typeof configPath !== "string" || configPath === "") {
    throw new ConfigError("--config <path> is required");
  }
  const file = realpath(configPath, `cannot read --config ${configPath}`);
  const project = realpath(projectDir, `cannot resolve the project directory ${projectDir}`);
  if (isInside(file, project)) {
    throw new ConfigError(
      `--config ${configPath} is inside the project directory, which the agent can write; keep the config outside it`,
    );
  }
  return file;
}

export const projectDirOf = (projectDir?: string, cwd = process.cwd()): string =>
  typeof projectDir === "string" && projectDir !== "" ? projectDir : cwd;

function windowsEnv(
  env: Readonly<Record<string, string | undefined>>,
  key: string,
): string | undefined {
  if (env[key] !== undefined) {
    return env[key];
  }
  const found = Object.keys(env).find((name) => name.toLowerCase() === key.toLowerCase());
  return found === undefined ? undefined : env[found];
}

function absoluteOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" && isAbsolute(value) ? value : undefined;
}

export function resolveStateDir({
  stateDir,
  env = process.env,
  platform = process.platform,
  home,
}: ResolveStateDirOptions = {}): string | undefined {
  const explicit = absoluteOrUndefined(stateDir);
  if (explicit !== undefined) {
    return explicit;
  }
  if (stateDir !== undefined) {
    return undefined;
  }

  if (platform === "win32") {
    const localAppData = absoluteOrUndefined(windowsEnv(env, "LOCALAPPDATA"));
    if (localAppData !== undefined) {
      return join(localAppData, STATE_APP_DIR);
    }
    const winHome = absoluteOrUndefined(
      home ?? windowsEnv(env, "USERPROFILE") ?? (env === process.env ? homedir() : undefined),
    );
    return winHome === undefined ? undefined : join(winHome, "AppData", "Local", STATE_APP_DIR);
  }

  const xdgState = absoluteOrUndefined(env.XDG_STATE_HOME);
  if (xdgState !== undefined) {
    return join(xdgState, STATE_APP_DIR);
  }
  const posixHome = absoluteOrUndefined(
    home ?? env.HOME ?? (env === process.env ? homedir() : undefined),
  );
  return posixHome === undefined ? undefined : join(posixHome, ".local", "state", STATE_APP_DIR);
}

const realOrUndefined = (path: string): string | undefined => {
  try {
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
};

export function resolveProjectRoot(root: string): ResolvedProjectRoot | undefined {
  if (!isAbsolute(root)) {
    return undefined;
  }
  const real = realOrUndefined(root);
  return real === undefined ? { path: resolve(root), real: false } : { path: real, real: true };
}

export function projectInsideRoots(
  projectDir: string,
  roots: readonly string[],
): ProjectFenceVerdict {
  const project = realOrUndefined(projectDir);
  if (project === undefined) {
    return { allowed: false, projectDir };
  }
  return { allowed: roots.some((root) => isInside(project, root)), projectDir: project };
}

export function writeReloadState(dir: string, state: unknown): void {
  const file = join(dir, RELOAD_STATE_FILE);
  if (state === undefined) {
    rmSync(file, { force: true });
    return;
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  replaceFile(file, temp, `${JSON.stringify(state)}\n`, 0o600);
}

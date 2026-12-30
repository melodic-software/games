import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";

import {
  type AuthConfig,
  ConfigError,
  parseConfigText,
  principalKey,
  type SqlServerConfig,
} from "../core/config.ts";
import { OutcomeError } from "../core/outcomes.ts";
import type { Redactor } from "../core/redactor.ts";

const STATE_APP_DIR = "sql-server-mcp";
const UNEXPANDED_REF = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/;
const FOLDS_CASE = process.platform === "win32" || process.platform === "darwin";

const foldPath = (target: string): string => (FOLDS_CASE ? target.toLowerCase() : target);

export function isInsidePath(child: string, dir: string): boolean {
  const rel = relative(foldPath(dir), foldPath(child));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function realpathOrThrow(target: string, failure: string): string {
  try {
    return realpathSync.native(target);
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : String(error);
    throw new ConfigError(`${failure}: ${code}`);
  }
}

export function projectDirOf(projectDir?: string, cwd: string = process.cwd()): string {
  return typeof projectDir === "string" && projectDir !== "" ? projectDir : cwd;
}

export function loadConfigFile(
  configPath: string,
  options: { readonly projectDir?: string | undefined } = {},
): SqlServerConfig {
  if (typeof configPath !== "string" || configPath === "") {
    throw new ConfigError("--config <path> is required");
  }
  const project = realpathOrThrow(
    projectDirOf(options.projectDir),
    `cannot resolve project directory ${projectDirOf(options.projectDir)}`,
  );
  const file = realpathOrThrow(configPath, `cannot read --config ${configPath}`);
  if (isInsidePath(file, project)) {
    throw new ConfigError(
      `--config ${configPath} is inside the project directory; keep config outside the repository`,
    );
  }
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ConfigError(`cannot read --config ${configPath}: ${detail}`);
  }
  return parseConfigText(text, `--config ${configPath}`);
}

export function isProjectAllowed(projectDir: string, roots: readonly string[]): boolean {
  let realProject: string;
  try {
    realProject = realpathSync.native(projectDir);
  } catch {
    return false;
  }
  return roots.some((root) => {
    if (!isAbsolute(root)) {
      return false;
    }
    try {
      return isInsidePath(realProject, realpathSync.native(root));
    } catch {
      return isInsidePath(realProject, root);
    }
  });
}

function absoluteOrUndefined(value: string | undefined): string | undefined {
  return typeof value === "string" && value !== "" && isAbsolute(value) ? value : undefined;
}

export function resolveStateDir(
  options: {
    readonly stateDir?: string | undefined;
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    readonly platform?: string | undefined;
  } = {},
): string | undefined {
  const explicit = absoluteOrUndefined(options.stateDir);
  if (explicit !== undefined) {
    return explicit;
  }
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  if (platform === "win32") {
    const localApp = absoluteOrUndefined(env["LOCALAPPDATA"]);
    if (localApp !== undefined) {
      return join(localApp, STATE_APP_DIR);
    }
    const winHome = absoluteOrUndefined(env["USERPROFILE"] ?? homedir());
    return winHome === undefined ? undefined : join(winHome, "AppData", "Local", STATE_APP_DIR);
  }
  const xdg = absoluteOrUndefined(env["XDG_STATE_HOME"]);
  if (xdg !== undefined) {
    return join(xdg, STATE_APP_DIR);
  }
  const posixHome = absoluteOrUndefined(env["HOME"] ?? homedir());
  return posixHome === undefined ? undefined : join(posixHome, ".local", "state", STATE_APP_DIR);
}

export type TediousAuthentication =
  | {
      readonly type: "default";
      readonly options: {
        readonly userName: string;
        readonly password: string;
      };
    }
  | {
      readonly type: "token-credential";
      readonly options: { readonly credential: unknown };
    };

export type AuthResolver = (
  environment: string,
  auth: AuthConfig,
) => Promise<TediousAuthentication>;

async function defaultAzureCredential(
  clientId: string | undefined,
  tenantId: string | undefined,
): Promise<unknown> {
  const identity = await import("@azure/identity");
  const opts = {
    ...(clientId === undefined ? {} : { managedIdentityClientId: clientId }),
    ...(tenantId === undefined ? {} : { tenantId }),
  };
  return new identity.DefaultAzureCredential(Object.keys(opts).length === 0 ? undefined : opts);
}

function readRequiredEnvVar(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  environment: string,
): string {
  const value = env[name];
  if (typeof value !== "string" || value === "" || UNEXPANDED_REF.test(value)) {
    throw new OutcomeError(
      `${environment}: environment variable ${name} is unset, empty, or unexpanded`,
      { code: "auth-failed", phase: "secret", environment },
    );
  }
  return value;
}

export function createAuthResolver(
  options: {
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    readonly redactor?: Redactor | undefined;
    readonly createCredential?: (
      clientId: string | undefined,
      tenantId: string | undefined,
    ) => Promise<unknown>;
  } = {},
): AuthResolver {
  const env = options.env ?? process.env;
  const createCredential = options.createCredential ?? defaultAzureCredential;
  const credentials = new Map<string, Promise<unknown>>();

  return async (environment, auth) => {
    if (auth.type === "sql-login") {
      const userName = readRequiredEnvVar(env, auth.user.env, environment);
      const password = readRequiredEnvVar(env, auth.password.env, environment);
      options.redactor?.register(password);
      return { type: "default", options: { userName, password } };
    }
    const key = principalKey(auth);
    let pending = credentials.get(key);
    if (pending === undefined) {
      pending = Promise.resolve()
        .then(() => createCredential(auth.clientId, auth.tenantId))
        .catch((error: unknown) => {
          credentials.delete(key);
          const detail = error instanceof Error ? error.message : String(error);
          throw new OutcomeError(`${environment}: entra-default credential failed: ${detail}`, {
            code: "auth-failed",
            phase: "secret",
            environment,
            cause: error,
          });
        });
      credentials.set(key, pending);
    }
    return { type: "token-credential", options: { credential: await pending } };
  };
}

import { join } from "node:path";

import { systemClock } from "../adapters/clock/system.ts";
import { resolveStateDir } from "../adapters/config/file.ts";
import {
  createEntraDefaultIdentity,
  type EntraDefaultIdentity,
} from "../adapters/identity/entra-default.ts";
import { createSqlLoginIdentity, type SqlLoginIdentity } from "../adapters/identity/sql-login.ts";
import { createSecretCache } from "../adapters/secret/cache.ts";
import { allowedEnvTag, createCommandSecretProvider } from "../adapters/secret/command.ts";
import type {
  CommandRefDescription,
  CommandResolveOptions,
  CommandSecretProvider,
} from "../adapters/secret/command-policy.ts";
import {
  createEnvSecretProvider,
  type EnvSecretDescription,
  type EnvSecretRef,
} from "../adapters/secret/env.ts";
import { createWindowsAcl, type WindowsAcl } from "../adapters/secret/windows-acl.ts";
import {
  SECRET_CACHE_ACL_TIMEOUT_MS,
  SECRET_COMMAND_MAX_STDOUT_BYTES,
  SECRET_COMMAND_TIMEOUT_MS,
} from "../kernel/config/defaults.ts";
import type { CommandSecretRef, SecretRef } from "../kernel/config/types.ts";
import { compareCodeUnits } from "../kernel/policy/values.ts";
import type { PoolClock } from "../kernel/session/pool-types.ts";
import { conforming, createHelperDirectory, type HelperDirectory } from "./helper-dir.ts";

export { conforming, createHelperDirectory };

type SecretDescription = CommandRefDescription | EnvSecretDescription;

export interface SecretProvidersOptions {
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly clock?: PoolClock | undefined;
  readonly cwd?: string | (() => Promise<string>) | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly helperDirectory?: HelperDirectory | undefined;
  readonly stateDir?: string | undefined;
  readonly onCacheOff?: (() => void) | undefined;
  readonly acl?: WindowsAcl | undefined;
  readonly log?: ((fields: Readonly<Record<string, unknown>>) => void) | undefined;
}

export interface SecretProviderRegistry {
  resolve(ref: SecretRef | undefined, options?: CommandResolveOptions): Promise<string>;
  describe(ref: SecretRef | undefined): SecretDescription;
  invalidate(key: string): void;
  close(): Promise<void>;
}

const secretCacheDir = (
  stateDir: string | undefined,
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
): string | undefined => {
  const dir = resolveStateDir({ stateDir, env, platform });
  return dir === undefined ? undefined : join(dir, "last-known-good");
};

const isCommandRef = (ref: SecretRef | undefined): ref is CommandSecretRef =>
  ref !== undefined && "command" in ref && Array.isArray(ref.command);

export function createSecretProviders({
  env = process.env,
  clock = systemClock,
  cwd,
  platform = process.platform,
  helperDirectory = createHelperDirectory({ platform }),
  stateDir,
  onCacheOff = () => {},
  acl: windowsAcl,
  log = () => {},
}: SecretProvidersOptions = {}): SecretProviderRegistry {
  const byEnv = createEnvSecretProvider(env);
  const commands = new Map<string, CommandSecretProvider>();
  const privateHelperDir = () => helperDirectory.get();
  const cacheDir = secretCacheDir(stateDir, env, platform);
  let acl: WindowsAcl | undefined;
  let toldCacheOff = false;
  const sharedAcl = (): WindowsAcl => {
    if (acl !== undefined) {
      return acl;
    }
    const base = windowsAcl ?? createWindowsAcl({ env, timeoutMs: SECRET_CACHE_ACL_TIMEOUT_MS });
    const protecting = new Map<string, Promise<void>>();
    const protectDirectory = (dir: string): Promise<void> => {
      let pending = protecting.get(dir);
      if (pending === undefined) {
        pending = base.protectDirectory(dir).catch((error: unknown) => {
          protecting.delete(dir);
          throw error;
        });
        protecting.set(dir, pending);
      }
      return pending;
    };
    acl = { ...base, protectDirectory };
    return acl;
  };
  const cacheFor = (maxAgeMs: number | undefined) => {
    if (cacheDir === undefined) {
      return undefined;
    }
    return createSecretCache({
      dir: cacheDir,
      platform,
      acl: platform === "win32" ? sharedAcl() : undefined,
      maxAgeMs,
    });
  };
  const commandFor = (ref: CommandSecretRef): CommandSecretProvider => {
    if (ref.cacheLastKnownGood && cacheDir === undefined && !toldCacheOff) {
      toldCacheOff = true;
      onCacheOff();
    }
    const settings = {
      timeoutMs: ref.timeoutMs ?? SECRET_COMMAND_TIMEOUT_MS,
      maxStdoutBytes: ref.maxStdoutBytes ?? SECRET_COMMAND_MAX_STDOUT_BYTES,
      allowedEnv: [...(ref.allowedEnv ?? [])].sort(compareCodeUnits),
    };
    const id = JSON.stringify([settings, ref.maxAgeMs ?? null]);
    let provider = commands.get(id);
    if (provider === undefined) {
      provider = createCommandSecretProvider({
        ...settings,
        env,
        cwd: cwd ?? privateHelperDir,
        clock,
        platform,
        cache: cacheFor(ref.maxAgeMs),
        log,
      });
      commands.set(id, provider);
    }
    return provider;
  };
  return conforming("secret", {
    resolve(ref: SecretRef | undefined, options?: CommandResolveOptions): Promise<string> {
      if (!isCommandRef(ref)) {
        return byEnv.resolve((ref ?? { env: "" }) as EnvSecretRef);
      }
      const provider = commandFor(ref);
      if (options?.cacheKey === undefined) {
        return provider.resolve(ref, options);
      }
      const cacheKey = JSON.stringify([
        options.cacheKey,
        ...allowedEnvTag(env, ref.allowedEnv ?? [], platform),
      ]);
      return provider.resolve(ref, { ...options, cacheKey });
    },
    describe: (ref: SecretRef | undefined): SecretDescription =>
      isCommandRef(ref)
        ? commandFor(ref).describe(ref)
        : byEnv.describe((ref ?? { env: "" }) as EnvSecretRef),
    invalidate(key: string): void {
      for (const provider of commands.values()) {
        provider.invalidate(key);
      }
    },
    async close(): Promise<void> {
      await Promise.all([...commands.values()].map((provider) => provider.close()));
      await helperDirectory.clear();
    },
  });
}

export interface IdentityProviders {
  readonly "sql-login": SqlLoginIdentity;
  readonly "entra-default": EntraDefaultIdentity;
}

export interface IdentityProvidersOptions {
  readonly secrets: SecretProviderRegistry;
  readonly createCredential?: ((clientId?: string, tenantId?: string) => unknown) | undefined;
  readonly register?: ((value: unknown) => void) | undefined;
  readonly warn?: ((message: string) => void) | undefined;
}

export const createIdentityProviders = ({
  secrets,
  createCredential,
  register,
  warn,
}: IdentityProvidersOptions): Readonly<IdentityProviders> =>
  Object.freeze({
    "sql-login": conforming(
      "identity",
      createSqlLoginIdentity({
        secrets,
        ...(register === undefined ? {} : { register }),
        ...(warn === undefined ? {} : { warn }),
      }),
    ),
    "entra-default": conforming(
      "identity",
      createEntraDefaultIdentity(createCredential === undefined ? {} : { createCredential }),
    ),
  });

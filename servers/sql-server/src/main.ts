#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";

import { loadSkillCatalog } from "@melodic-software/mcp-skills";

import { type SystemClock, systemClock } from "./adapters/clock/system.ts";
import { projectDirOf, projectInsideRoots } from "./adapters/config/file.ts";
import { tediousDriver } from "./adapters/driver/tedious.ts";
import type { WindowsAcl } from "./adapters/secret/windows-acl.ts";
import type { EnvironmentBinding } from "./kernel/config/types.ts";
import type { ConfigSource } from "./kernel/session/config-generation-types.ts";
import type { DriverPort } from "./kernel/session/pool-types.ts";
import { formatEvent } from "./kernel/session/session.ts";
import {
  createServer,
  createTediousExecutor,
  fatalLine,
  REDACTOR,
  registryFor,
  type TediousExecutorOptions,
} from "./main/executor.ts";
import { type ClosableExecutor, createMainRuntime } from "./main/runtime.ts";
import {
  createHelperDirectory,
  createIdentityProviders,
  createSecretProviders,
} from "./main/secrets.ts";
import {
  buildProtectHooks,
  createSinkRegistry,
  pruneBeforeImagesOnStart,
  reportUnresolved,
} from "./main/sinks.ts";
import { type LaunchArgs, parseRegistrationArgs, UsageError } from "./mcp/launch-args.ts";
import { createServer as createMcpServer, serveStdio } from "./mcp/server.ts";

export {
  createHelperDirectory,
  createIdentityProviders,
  createSecretProviders,
  createServer,
  createTediousExecutor,
  fatalLine,
  registryFor,
};

const { version } = JSON.parse(readFileSync(new URL(import.meta.resolve("#package")), "utf8")) as {
  readonly version: string;
};

export interface MainOptions {
  readonly argv?: readonly string[] | undefined;
  readonly createExecutor?:
    | ((binding: EnvironmentBinding, options: TediousExecutorOptions) => ClosableExecutor)
    | undefined;
  readonly configSource?: ConfigSource | undefined;
  readonly driver?: DriverPort | undefined;
  readonly clock?: SystemClock | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly createCredential?: ((clientId?: string, tenantId?: string) => unknown) | undefined;
  readonly input?: Readable | undefined;
  readonly output?: Writable | undefined;
  readonly stderr?: Writable | undefined;
  readonly projectDir?: string | undefined;
  readonly ownerOnly?: WindowsAcl | undefined;
}

export async function main({
  argv = process.argv.slice(2),
  createExecutor,
  configSource,
  driver = tediousDriver,
  clock = systemClock,
  env = process.env,
  createCredential,
  input = process.stdin,
  output = process.stdout,
  stderr = process.stderr,
  projectDir,
  ownerOnly,
}: MainOptions = {}): Promise<number> {
  let launch: LaunchArgs;
  try {
    launch = parseRegistrationArgs(argv);
  } catch (error: unknown) {
    if (error instanceof UsageError) {
      stderr.write(`sql-server: ${error.message}\n`);
      return 2;
    }
    throw error;
  }

  const resolvedProjectDir = projectDir ?? projectDirOf(launch.projectDir);
  const protect = buildProtectHooks({ ownerOnly, env });
  const writeLine = (line: string): void => {
    stderr.write(`${REDACTOR.redact(line)}\n`);
  };
  const secrets = createSecretProviders({
    env,
    clock,
    stateDir: launch.stateDir,
    onCacheOff: () =>
      writeLine(
        formatEvent({
          event: "last-known-good-off",
          reason:
            "no --state-dir, and no default state directory (XDG_STATE_HOME / HOME / LOCALAPPDATA) resolved to an absolute path",
        }),
      ),
    log: (fields) => writeLine(formatEvent(fields)),
  });
  const identities = createIdentityProviders({
    secrets,
    createCredential,
    register: REDACTOR.register,
    warn: writeLine,
  });
  const sinks = createSinkRegistry({
    projectDir: resolvedProjectDir,
    clock,
    redact: REDACTOR.redact,
    protect,
    writeLine,
  });
  const runtime = createMainRuntime({
    launch,
    configSource,
    resolvedProjectDir,
    driver,
    clock,
    env,
    identities,
    sinks,
    createExecutor,
    writeLine,
  });
  const startAudit =
    runtime.startConfig === undefined ? undefined : sinks.auditFor(runtime.startConfig);
  const scanned = Promise.all([
    reportUnresolved(startAudit, writeLine),
    pruneBeforeImagesOnStart(startAudit, writeLine),
  ]);
  const toolRegistry = registryFor(launch, runtime.startConfig, writeLine);
  const skills = loadSkillCatalog(fileURLToPath(new URL("../skills/", import.meta.url)), {
    log: writeLine,
    logPrefix: "sql-server",
    exclude: ["setup"],
  });
  const server = createMcpServer({
    registry: toolRegistry,
    state: runtime.generations,
    serverInfo: { name: "sql-server", version },
    log: writeLine,
    clock,
    skills,
    stats: { record: runtime.statsRecord },
    fence: (roots) => projectInsideRoots(resolvedProjectDir, roots),
  });
  try {
    await serveStdio(server, {
      input,
      output,
      redact: REDACTOR.redact,
      redactValues: REDACTOR.redactValues,
    });
  } finally {
    runtime.generations.close();
    await scanned;
    await runtime.close();
    await secrets.close();
    await sinks.closeStats();
  }
  return 0;
}

function isDirectEntry(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  const exitOn = (event: string) => (error: unknown) => {
    process.stderr.write(`${fatalLine(event, error)}\n`);
    process.exit(1);
  };
  process.on("uncaughtException", exitOn("uncaught-exception"));
  process.on("unhandledRejection", exitOn("unhandled-rejection"));
  process.exitCode = await main();
}

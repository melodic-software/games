#!/usr/bin/env node
import { writeStderr } from "@melodic-software/mcp-skills/sdk";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { ConfigError, type SqlServerConfig } from "./core/config.ts";
import { createRedactor } from "./core/redactor.ts";
import { createJsonlAuditSink, createJsonlStatsSink } from "./node/audit.ts";
import { loadConfigFile, projectDirOf } from "./node/config-file.ts";
import { type LaunchArgs, parseRegistrationArgs, UsageError } from "./node/launch-args.ts";
import { createSqlServer } from "./node/server.ts";

async function main(): Promise<void> {
  let args: LaunchArgs;
  try {
    args = parseRegistrationArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      writeStderr(error.message);
      process.exitCode = 2;
      return;
    }
    throw error;
  }

  const projectDir = projectDirOf(args.projectDir);
  const redactor = createRedactor();
  const log = (line: string): void => writeStderr(redactor.redact(line));

  let config: SqlServerConfig | undefined;
  let configError: string | undefined;
  try {
    config = loadConfigFile(args.configPath, { projectDir });
  } catch (error) {
    configError = error instanceof ConfigError ? error.message : String(error);
    log(`sql-server-mcp started with invalid config: ${configError}`);
  }

  const audit =
    config?.audit === undefined
      ? undefined
      : createJsonlAuditSink({
          dir: config.audit.dir,
          refuseInside: [projectDir],
          redact: (text) => redactor.redact(text),
        });
  const stats =
    config?.stats === undefined
      ? undefined
      : createJsonlStatsSink({
          dir: config.stats.dir,
          refuseInside: [projectDir],
          onError: (err) => log(`sql-server-mcp stats error: ${err.message}`),
        });

  const instance = createSqlServer({
    config,
    configError,
    allowedEnvironments: args.environments,
    writeEnabled: args.write,
    approvalOptOut: args.approvalOptOut,
    projectDir,
    audit,
    stats,
    redactor,
    log,
  });

  const shutdown = (): void => {
    void instance.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await instance.server.connect(new StdioServerTransport());
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  writeStderr(`sql-server-mcp failed to start: ${message}`);
  process.exitCode = 1;
}

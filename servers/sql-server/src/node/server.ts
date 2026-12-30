import { fileURLToPath } from "node:url";

import { loadSkillCatalog, type SkillCatalog } from "@melodic-software/mcp-skills";
import { registerSkillCatalog, writeStderr } from "@melodic-software/mcp-skills/sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import type { SqlServerConfig } from "../core/config.ts";
import { OutcomeError, ToolInputError } from "../core/outcomes.ts";
import type { BoundEnvironment } from "../core/policy.ts";
import { createPreviewTokenStore } from "../core/preview-tokens.ts";
import { createRedactor, type Redactor } from "../core/redactor.ts";
import type { AuditSink, StatsSink } from "./audit.ts";
import { type AuthResolver, createAuthResolver, isProjectAllowed } from "./config-file.ts";
import {
  createConfigController,
  formatToolError,
  resolveUnapprovedWrites,
  scrubToolResult,
} from "./config-reload.ts";
import { type SqlDriver, tediousDriver } from "./driver.ts";
import { registerReadTools } from "./read-tools.ts";
import { createSession, type SqlSession } from "./session.ts";
import { registerWriteTools } from "./write-tool.ts";

export const SERVER_NAME = "sql-server-mcp";
export const SERVER_VERSION = "0.19.0";
export const DEFAULT_SKILLS_DIR = fileURLToPath(new URL("../../skills", import.meta.url));

export interface CreateSqlServerOptions {
  readonly config?: SqlServerConfig | undefined;
  readonly configError?: string | undefined;
  readonly configSource?: (() => SqlServerConfig) | undefined;
  readonly allowedEnvironments?: readonly string[] | undefined;
  readonly writeEnabled?: boolean | undefined;
  readonly approvalOptOut?: boolean | undefined;
  readonly projectDir?: string | undefined;
  readonly driver?: SqlDriver | undefined;
  readonly resolveAuth?: AuthResolver | undefined;
  readonly audit?: AuditSink | undefined;
  readonly stats?: StatsSink | undefined;
  readonly redactor?: Redactor | undefined;
  readonly skillsDir?: string | undefined;
  readonly skillCatalog?: SkillCatalog | undefined;
  readonly enableSkillsExtension?: boolean | undefined;
  readonly now?: (() => number) | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

export interface SqlServerInstance {
  readonly server: McpServer;
  readonly redactor: Redactor;
  readonly unapprovedWrites: boolean;
  close(): Promise<void>;
}

export function createSqlServer(options: CreateSqlServerOptions = {}): SqlServerInstance {
  const redactor = options.redactor ?? createRedactor();
  const log = (line: string): void => (options.log ?? writeStderr)(redactor.redact(line));
  const now = options.now ?? Date.now;
  const driver = options.driver ?? tediousDriver;
  const resolveAuth = options.resolveAuth ?? createAuthResolver({ redactor });
  const writeEnabled = Boolean(options.writeEnabled);
  const sessions = new Map<string, SqlSession>();
  const retireEnvironment = (environment: string): void => {
    for (const role of ["read", "write"] as const) {
      const key = `${environment}:${role}`;
      const existing = sessions.get(key);
      if (existing !== undefined) {
        sessions.delete(key);
        void existing.close();
      }
    }
  };
  const controller = createConfigController({
    config: options.config,
    configError: options.configError,
    configSource: options.configSource,
    allowedEnvironments: options.allowedEnvironments,
    writeEnabled,
    now,
    onRetire: retireEnvironment,
  });
  const unapprovedWrites = resolveUnapprovedWrites({
    approvalOptOut: options.approvalOptOut,
    writeEnabled: options.writeEnabled,
    config: options.config,
    configFailure: controller.configFailure,
    allowedEnvs: controller.allowedEnvs,
    log,
  });

  const sessionFor = (binding: BoundEnvironment, role: "read" | "write"): SqlSession => {
    const key = `${binding.environment}:${role}`;
    let existing = sessions.get(key);
    if (existing === undefined) {
      existing = createSession(binding, {
        driver,
        resolveAuth,
        role,
        log,
        now,
      });
      sessions.set(key, existing);
    }
    return existing;
  };

  const checkProject = (binding: BoundEnvironment): void => {
    controller.assertOpen(binding.environment);
    if (binding.allowedProjectRoots === undefined) {
      return;
    }
    if (
      options.projectDir === undefined ||
      !isProjectAllowed(options.projectDir, binding.allowedProjectRoots)
    ) {
      throw new ToolInputError(
        `project directory is outside ${binding.environment}.allowedProjectRoots`,
        {
          code: "project-not-allowed",
          environment: binding.environment,
        },
      );
    }
  };

  const runTool = async (tool: string, work: () => Promise<unknown>): Promise<CallToolResult> => {
    const started = now();
    try {
      controller.refresh();
      if (controller.configFailure !== undefined) {
        throw new ToolInputError(controller.configFailure, { code: "config-invalid" });
      }
      const data = await work();
      options.stats?.record({ tool, outcome: "ok", durationMs: now() - started });
      return scrubToolResult(data, redactor, controller.heldNote());
    } catch (error) {
      const code =
        error instanceof ToolInputError || error instanceof OutcomeError ? error.code : "internal";
      options.stats?.record({ tool, outcome: code, durationMs: now() - started });
      return formatToolError(error, tool, redactor, controller.heldNote());
    }
  };

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "SQL Server and Azure SQL Database MCP server. Call describe_environments first. " +
        "Read-only database principals enforce read safety; writes require --write, expectedRows, and approval.",
    },
  );

  const toolCtx = { environments: controller.environments, sessionFor, checkProject, runTool };
  registerReadTools(server, toolCtx);
  registerWriteTools(server, {
    ...toolCtx,
    writeEnabled,
    unapprovedWrites,
    previewTokens: createPreviewTokenStore(),
    audit: options.audit,
    now,
  });

  server.server.registerCapabilities({ tools: { listChanged: false } });

  const catalog =
    options.skillCatalog ??
    loadSkillCatalog(options.skillsDir ?? DEFAULT_SKILLS_DIR, {
      exclude: ["setup"],
      log,
      logPrefix: SERVER_NAME,
    });
  registerSkillCatalog(
    server,
    catalog,
    options.enableSkillsExtension === undefined
      ? {}
      : { enableSkillsExtension: options.enableSkillsExtension },
  );

  return {
    server,
    redactor,
    unapprovedWrites,
    async close() {
      await Promise.allSettled([
        ...[...sessions.values()].map((session) => session.close()),
        options.stats?.close() ?? Promise.resolve(),
      ]);
      sessions.clear();
    },
  };
}

export {
  type CreateSqlServerDescriptorOptions,
  createSqlServerDescriptor,
  DEFAULT_ENTRY_PATH,
  DEFAULT_SERVER_NAME,
  forwardedEnvMap,
} from "./descriptor.ts";
export {
  type LaunchArgs,
  parseRegistrationArgs,
  UsageError,
} from "./launch-args.ts";

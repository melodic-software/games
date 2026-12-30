import { fileURLToPath } from "node:url";

import { loadSkillCatalog, type SkillCatalog } from "@melodic-software/mcp-skills";
import { registerSkillCatalog, writeStderr } from "@melodic-software/mcp-skills/sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import type { SqlServerConfig } from "../core/config.ts";
import { CATALOG, OutcomeError, type RefusalPayload, ToolInputError } from "../core/outcomes.ts";
import { approvalOptOutProblems, type BoundEnvironment, bindAllowList } from "../core/policy.ts";
import { createPreviewTokenStore } from "../core/preview-tokens.ts";
import { createRedactor, type Redactor } from "../core/redactor.ts";
import type { AuditSink, StatsSink } from "./audit.ts";
import { type AuthResolver, createAuthResolver, isProjectAllowed } from "./config-file.ts";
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

function scrubResult(data: unknown, redactor: Redactor): CallToolResult {
  return {
    content: [{ type: "text", text: redactor.redactValues(JSON.stringify(data)) }],
  };
}

function makeErrorResult(message: string, refusal: RefusalPayload): CallToolResult {
  return {
    content: [{ type: "text", text: `${message}\n${JSON.stringify(refusal)}` }],
    structuredContent: { ...refusal, message },
    isError: true,
  };
}

function formatToolError(error: unknown, tool: string, redactor: Redactor): CallToolResult {
  if (error instanceof ToolInputError) {
    return makeErrorResult(redactor.redact(error.message), error.refusal);
  }
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = redactor.redact(`the ${tool} call failed: ${rawMessage}`);
  if (error instanceof OutcomeError) {
    return makeErrorResult(message, error.refusal);
  }
  return makeErrorResult(message, { code: "internal", next: CATALOG.internal });
}

function resolveBindings(
  options: CreateSqlServerOptions,
  writeEnabled: boolean,
): {
  readonly environments: Map<string, BoundEnvironment>;
  readonly configFailure: string | undefined;
  readonly allowedEnvs: readonly string[];
} {
  const allowedEnvs =
    options.allowedEnvironments ?? Object.keys(options.config?.environments ?? {});
  if (options.configError !== undefined) {
    return {
      environments: new Map(),
      configFailure: options.configError,
      allowedEnvs,
    };
  }
  if (options.config === undefined) {
    return { environments: new Map(), configFailure: undefined, allowedEnvs };
  }
  try {
    return {
      environments: bindAllowList(options.config, allowedEnvs, {
        write: writeEnabled,
      }),
      configFailure: undefined,
      allowedEnvs,
    };
  } catch (error) {
    return {
      environments: new Map(),
      configFailure: error instanceof Error ? error.message : String(error),
      allowedEnvs,
    };
  }
}

function resolveUnapprovedWrites(
  options: CreateSqlServerOptions,
  configFailure: string | undefined,
  allowedEnvs: readonly string[],
  log: (line: string) => void,
): boolean {
  if (!options.approvalOptOut) {
    return false;
  }
  const problems =
    configFailure === undefined
      ? approvalOptOutProblems(options.config, allowedEnvs, {
          write: Boolean(options.writeEnabled),
        })
      : [configFailure];
  if (problems.length === 0) {
    return true;
  }
  for (const problem of problems) {
    log(`sql-server: --no-approval ignored: ${problem}`);
  }
  return false;
}

export function createSqlServer(options: CreateSqlServerOptions = {}): SqlServerInstance {
  const redactor = options.redactor ?? createRedactor();
  const log = (line: string): void => (options.log ?? writeStderr)(redactor.redact(line));
  const now = options.now ?? Date.now;
  const driver = options.driver ?? tediousDriver;
  const resolveAuth = options.resolveAuth ?? createAuthResolver({ redactor });
  const writeEnabled = Boolean(options.writeEnabled);
  const { environments, configFailure, allowedEnvs } = resolveBindings(options, writeEnabled);
  const unapprovedWrites = resolveUnapprovedWrites(options, configFailure, allowedEnvs, log);

  const sessions = new Map<string, SqlSession>();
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
      if (configFailure !== undefined) {
        throw new ToolInputError(configFailure, { code: "config-invalid" });
      }
      const data = await work();
      options.stats?.record({
        tool,
        outcome: "ok",
        durationMs: now() - started,
      });
      return scrubResult(data, redactor);
    } catch (error) {
      const code =
        error instanceof ToolInputError || error instanceof OutcomeError ? error.code : "internal";
      options.stats?.record({
        tool,
        outcome: code,
        durationMs: now() - started,
      });
      return formatToolError(error, tool, redactor);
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

  const toolCtx = { environments, sessionFor, checkProject, runTool };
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

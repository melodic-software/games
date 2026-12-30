import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { type LimitsConfig, MAX_RESULT_CHARS } from "../core/config.ts";
import { ToolInputError } from "../core/outcomes.ts";
import { type BoundEnvironment, resolveTarget } from "../core/policy.ts";
import { describeEnvironment, resolveEffectiveSettings } from "../core/preview-tokens.ts";
import {
  runDescribeObject,
  runListDatabases,
  runListObjects,
  runQuery,
} from "./read-operations.ts";
import type { SqlSession } from "./session.ts";

const MAX_RESULT_SIZE_META = "anthropic/maxResultSizeChars";
const READ_ONLY_ANNOTATION = { readOnlyHint: true } as const;
const MAX_SCHEMAS = 50;

export interface ToolRegistryContext {
  readonly environments: ReadonlyMap<string, BoundEnvironment>;
  readonly sessionFor: (binding: BoundEnvironment, role: "read" | "write") => SqlSession;
  readonly checkProject: (binding: BoundEnvironment) => void;
  readonly runTool: (tool: string, work: () => Promise<unknown>) => Promise<CallToolResult>;
}

export const envArgSchema = z.string().min(1).optional().describe("Configured environment name.");
export const dbArgSchema = z.string().min(1).optional().describe("Target database name.");
export const schemaArgSchema = z.string().min(1).optional().describe("Target schema name.");

export function assertStatementLength(
  binding: BoundEnvironment,
  sql: string,
  overrideLimits?: LimitsConfig,
): void {
  const maxChars = resolveEffectiveSettings(binding, overrideLimits).limits.maxStatementChars;
  if (maxChars !== undefined && sql.length > maxChars) {
    throw new ToolInputError(
      `statement length ${sql.length} exceeds maxStatementChars (${maxChars})`,
      {
        code: "statement-too-long",
        environment: binding.environment,
      },
    );
  }
}

export function registerReadTools(server: McpServer, ctx: ToolRegistryContext): void {
  server.registerTool(
    "describe_environments",
    {
      title: "Describe configured environments",
      description:
        "Lists each environment in this registration's allow-list, its databases/patterns, defaultDatabase, readMode, local flag, write mode, and limits without connecting to any database.",
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATION,
    },
    async () =>
      ctx.runTool("describe_environments", async () => ({
        environments: [...ctx.environments.values()].map((binding) => describeEnvironment(binding)),
      })),
  );

  server.registerTool(
    "list_databases",
    {
      title: "List databases",
      description: "Lists allow-listed databases visible on one environment's server.",
      inputSchema: { environment: envArgSchema },
      annotations: READ_ONLY_ANNOTATION,
    },
    async ({ environment }, extra) =>
      ctx.runTool("list_databases", async () => {
        const { binding, database } = resolveTarget({
          environments: ctx.environments,
          environment,
        });
        ctx.checkProject(binding);
        return runListDatabases(ctx.sessionFor(binding, "read"), database, extra.signal);
      }),
  );

  server.registerTool(
    "list_objects",
    {
      title: "List schemas, tables and views",
      description: "Lists schemas, tables and views visible to the read principal in one database.",
      inputSchema: {
        environment: envArgSchema,
        database: dbArgSchema,
        schema: schemaArgSchema,
        schemas: z.array(z.string().min(1)).min(1).max(MAX_SCHEMAS).optional(),
      },
      annotations: READ_ONLY_ANNOTATION,
      _meta: { [MAX_RESULT_SIZE_META]: MAX_RESULT_CHARS },
    },
    async ({ environment, database, schema, schemas }, extra) =>
      ctx.runTool("list_objects", async () => {
        const target = resolveTarget({
          environments: ctx.environments,
          environment,
          database,
        });
        ctx.checkProject(target.binding);
        const filter = [
          ...new Set([...(schemas ?? []), ...(schema === undefined ? [] : [schema])]),
        ];
        return runListObjects(
          ctx.sessionFor(target.binding, "read"),
          target.database,
          filter,
          extra.signal,
        );
      }),
  );

  server.registerTool(
    "describe_object",
    {
      title: "Describe a table or view",
      description: "Returns columns, keys, and indexes for one table or view.",
      inputSchema: {
        name: z.string().min(1).describe("Table or view name."),
        environment: envArgSchema,
        database: dbArgSchema,
        schema: schemaArgSchema,
      },
      annotations: READ_ONLY_ANNOTATION,
      _meta: { [MAX_RESULT_SIZE_META]: MAX_RESULT_CHARS },
    },
    async ({ name, environment, database, schema }, extra) =>
      ctx.runTool("describe_object", async () => {
        const target = resolveTarget({
          environments: ctx.environments,
          environment,
          database,
        });
        ctx.checkProject(target.binding);
        return runDescribeObject(
          ctx.sessionFor(target.binding, "read"),
          { database: target.database, name, schema },
          extra.signal,
        );
      }),
  );

  server.registerTool(
    "query",
    {
      title: "Run one read query",
      description:
        "Runs a read query against the configured read principal. Returns columns, rows, rowCount, and truncated.",
      inputSchema: {
        sql: z.string().min(1).describe("SQL query to execute."),
        environment: envArgSchema,
        database: dbArgSchema,
      },
      annotations: READ_ONLY_ANNOTATION,
      _meta: { [MAX_RESULT_SIZE_META]: MAX_RESULT_CHARS },
    },
    async ({ sql, environment, database }, extra) =>
      ctx.runTool("query", async () => {
        const target = resolveTarget({
          environments: ctx.environments,
          environment,
          database,
        });
        ctx.checkProject(target.binding);
        assertStatementLength(target.binding, sql);
        return runQuery(ctx.sessionFor(target.binding, "read"), target.database, sql, extra.signal);
      }),
  );
}

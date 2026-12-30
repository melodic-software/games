import { randomUUID } from "node:crypto";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { PREVIEW_TOKEN_LIFETIME_MS, WRITE_MAX_ROWS_CEILING } from "../core/config.ts";
import { type PreparedWrite, prepareWrite } from "../core/framing.ts";
import { OutcomeError, ToolInputError } from "../core/outcomes.ts";
import { type BoundEnvironment, checkWritePolicy, resolveTarget } from "../core/policy.ts";
import { type PreviewTokenStore, verifyPreviewToken } from "../core/preview-tokens.ts";
import { type AuditSink, AuditUnavailableError } from "./audit.ts";
import {
  assertStatementLength,
  dbArgSchema,
  envArgSchema,
  schemaArgSchema,
  type ToolRegistryContext,
} from "./read-tools.ts";
import { runPreviewWrite, runWrite } from "./write-operations.ts";

const REQUIRES_USER_INTERACTION_META = "anthropic/requiresUserInteraction";
const READ_ONLY_ANNOTATION = { readOnlyHint: true } as const;
const DESTRUCTIVE_ANNOTATION = { destructiveHint: true } as const;

export interface WriteToolContext extends ToolRegistryContext {
  readonly writeEnabled: boolean;
  readonly unapprovedWrites: boolean;
  readonly previewTokens: PreviewTokenStore;
  readonly audit: AuditSink | undefined;
  readonly now: () => number;
}

async function openAuditRecord(
  audit: AuditSink | undefined,
  binding: BoundEnvironment,
  input: {
    readonly database: string;
    readonly sql: string;
    readonly expectedRows: number;
    readonly prepared: PreparedWrite;
  },
): Promise<string | undefined> {
  if (!binding.local && audit === undefined) {
    throw new ToolInputError("non-local writes require audit.dir in config", {
      code: "audit-unavailable",
      environment: binding.environment,
    });
  }
  if (audit === undefined) {
    return undefined;
  }
  try {
    const opened = await audit.pending({
      callId: randomUUID(),
      environment: binding.environment,
      database: input.database,
      statementKind: input.prepared.kind,
      statementText: input.sql,
      keepText: Boolean(binding.audit?.keepText),
      expectedRows: input.expectedRows,
      serverIdentity: binding.expect,
    });
    return opened.id;
  } catch (error) {
    const detail = error instanceof AuditUnavailableError ? error.message : String(error);
    throw new ToolInputError(detail, {
      code: "audit-unavailable",
      environment: binding.environment,
      cause: error,
    });
  }
}

async function executeWrite(
  server: McpServer,
  ctx: WriteToolContext,
  args: {
    readonly sql: string;
    readonly expectedRows: number;
    readonly environment?: string | undefined;
    readonly database?: string | undefined;
    readonly previewToken?: string | undefined;
  },
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const { sql, expectedRows, environment, database, previewToken } = args;
  const target = resolveTarget({
    environments: ctx.environments,
    environment,
    database,
    isWrite: true,
  });
  const { binding } = target;
  ctx.checkProject(binding);
  checkWritePolicy({
    binding,
    writeEnabled: ctx.writeEnabled,
    expectedRows,
    client: server.server.getClientVersion()?.name,
  });
  assertStatementLength(binding, sql, binding.write?.limits);
  const prepared = prepareWrite(sql, expectedRows);
  if (!prepared.ok) {
    throw new ToolInputError(`write guard refused statement: ${prepared.reason}`, {
      code: "statement-refused",
      environment: binding.environment,
    });
  }
  verifyPreviewToken(ctx.previewTokens, binding, {
    database: target.database,
    sql,
    expectedRows,
    previewToken,
    now: ctx.now(),
  });
  const pendingId = await openAuditRecord(ctx.audit, binding, {
    database: target.database,
    sql,
    expectedRows,
    prepared,
  });
  const batchSql = prepared.terminated ? prepared.statement : `${prepared.statement}\n;`;
  const outcome = await runWrite(
    ctx.sessionFor(binding, "write"),
    {
      database: target.database,
      statement: batchSql,
      expectedRows,
      kind: prepared.kind,
      unapproved: ctx.unapprovedWrites,
    },
    signal,
  );
  let auditFailed = false;
  if (ctx.audit !== undefined && pendingId !== undefined) {
    await ctx.audit
      .outcome({ pendingId, outcome: outcome.outcome, actualRows: outcome.rowCount })
      .catch(() => {
        auditFailed = true;
      });
  }
  if (outcome.outcome === "committed" && !("error" in outcome)) {
    return {
      committed: true,
      outcome: "committed",
      rowCount: outcome.rowCount,
      ...(auditFailed ? { auditFailed: true } : {}),
    };
  }
  if ("error" in outcome) {
    outcome.error.auditFailed = auditFailed;
    throw outcome.error;
  }
  throw new OutcomeError("unexpected write outcome", {
    code: "unknown",
    environment: binding.environment,
    sent: true,
    auditFailed,
  });
}

async function executePreview(
  ctx: WriteToolContext,
  args: {
    readonly name: string;
    readonly environment?: string | undefined;
    readonly database?: string | undefined;
    readonly schema?: string | undefined;
    readonly sql?: string | undefined;
    readonly expectedRows?: number | undefined;
  },
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const { name, environment, database, schema, sql, expectedRows } = args;
  if ((sql === undefined) !== (expectedRows === undefined)) {
    throw new ToolInputError("preview_write takes sql and expectedRows together, or neither");
  }
  const target = resolveTarget({ environments: ctx.environments, environment, database });
  ctx.checkProject(target.binding);
  if (sql !== undefined && expectedRows !== undefined) {
    assertStatementLength(target.binding, sql, target.binding.write?.limits);
    const check = prepareWrite(sql, expectedRows);
    if (!check.ok) {
      throw new ToolInputError(`write guard refused statement: ${check.reason}`, {
        code: "statement-refused",
        environment: target.binding.environment,
      });
    }
  }
  const preview = await runPreviewWrite(
    ctx.sessionFor(target.binding, "read"),
    { database: target.database, name, schema },
    signal,
  );
  const confirmAbove = target.binding.write?.confirmAbove;
  const maxRows = target.binding.write?.maxRows;
  if (
    sql === undefined ||
    expectedRows === undefined ||
    confirmAbove === undefined ||
    expectedRows <= confirmAbove ||
    (maxRows !== undefined && expectedRows > maxRows)
  ) {
    return preview;
  }
  const previewToken = ctx.previewTokens.issue(
    { environment: target.binding.environment, database: target.database, sql, expectedRows },
    {
      now: ctx.now(),
      lifetimeMs: target.binding.write?.previewTokenLifetimeMs ?? PREVIEW_TOKEN_LIFETIME_MS,
    },
  );
  return { ...preview, previewToken };
}

export function registerWriteTools(server: McpServer, ctx: WriteToolContext): void {
  const expectedRowsArg = z
    .number()
    .int()
    .min(0)
    .max(WRITE_MAX_ROWS_CEILING)
    .describe("Exact row count the write statement must affect to commit.");

  server.registerTool(
    "preview_write",
    {
      title: "Preview write triggers and cascades",
      description:
        "Lists triggers and cascading foreign keys for a target table, and issues a one-time previewToken when expectedRows exceeds write.confirmAbove.",
      inputSchema: {
        name: z.string().min(1).describe("Target table name."),
        environment: envArgSchema,
        database: dbArgSchema,
        schema: schemaArgSchema,
        sql: z.string().min(1).optional(),
        expectedRows: expectedRowsArg.optional(),
      },
      annotations: READ_ONLY_ANNOTATION,
    },
    async (args, extra) =>
      ctx.runTool("preview_write", () => executePreview(ctx, args, extra.signal)),
  );

  server.registerTool(
    "write",
    {
      title: "Run one counted write",
      description:
        "Runs one INSERT, UPDATE, DELETE or MERGE inside a transaction, committing only when ROWCOUNT_BIG() equals expectedRows.",
      inputSchema: {
        sql: z.string().min(1).describe("Single DML write statement."),
        expectedRows: expectedRowsArg,
        environment: envArgSchema,
        database: dbArgSchema,
        previewToken: z.string().min(1).optional(),
      },
      annotations: DESTRUCTIVE_ANNOTATION,
      ...(ctx.unapprovedWrites ? {} : { _meta: { [REQUIRES_USER_INTERACTION_META]: true } }),
    },
    async (args, extra) =>
      ctx.runTool("write", () => executeWrite(server, ctx, args, extra.signal)),
  );
}

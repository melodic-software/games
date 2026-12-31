import { randomUUID } from "node:crypto";

import { PREVIEW_TOKEN_LIFETIME_MS } from "../../kernel/config/defaults.ts";
import type { EnvironmentBinding } from "../../kernel/config/types.ts";
import {
  acceptClient,
  closeRecord,
  openRecord,
  requireAudit,
} from "../../kernel/policy/audited-call.ts";
import { ToolInputError } from "../../kernel/policy/refusals.ts";
import {
  databaseProperty,
  environmentProperty,
  nonEmptyString,
  REQUIRES_USER_INTERACTION,
  schemaProperty,
  type ToolEntry,
} from "../../kernel/policy/tool-registry.ts";
import {
  type PreviewOperations,
  previewOperations,
  type WriteOperations,
  writeOperations,
} from "./operations.ts";
import { prepareBeforeImageCapture } from "./statement.ts";
import {
  buildBeforeImageOption,
  executeWriteCall,
  expectedRowsProperty,
  finalizeWriteOutcome,
  needsToken,
  nowOf,
  PREVIEW_TOKENS,
  prepared,
  requireToken,
  takeToken,
  type WallClock,
  type WriteAuditSink,
  type WriteToolArgs,
} from "./tool-helpers.ts";

export { type PreviewOperations, previewOperations, type WriteOperations, writeOperations };

interface PreviewWriteToolInput {
  readonly executor: PreviewOperations;
  readonly binding: EnvironmentBinding;
  readonly database: string;
  readonly args: {
    readonly name: string;
    readonly schema?: string;
    readonly sql?: string;
    readonly expectedRows?: number;
  };
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
  readonly clock?: WallClock | undefined;
}

interface WriteToolInput {
  readonly writeExecutor: WriteOperations;
  readonly binding: EnvironmentBinding;
  readonly database: string;
  readonly args: WriteToolArgs;
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
  readonly client?: string | undefined;
  readonly audit?: WriteAuditSink | undefined;
  readonly clock?: WallClock | undefined;
  readonly unapproved?: boolean | undefined;
}

export const WRITE_TOOLS: readonly ToolEntry[] = [
  {
    definition: {
      name: "preview_write",
      title: "Preview what a write to a table sets off",
      description:
        "Lists the triggers on one table and the foreign keys whose ON DELETE or ON UPDATE action cascades from it, " +
        "with the triggers on each table a cascade reaches. Run it before write and show it to the person approving: " +
        "the write's row-count check counts only the target table's rows. It lists only what this registration's read login can see. " +
        "Given the write's sql and expectedRows as well, it checks the statement and, when the environment's write.confirmAbove asks for one, " +
        "returns a previewToken that write takes once, for that environment, database, sql and expectedRows.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          environment: environmentProperty,
          database: databaseProperty,
          schema: schemaProperty,
          name: nonEmptyString("The table the write targets."),
          sql: nonEmptyString(
            "The write statement, exactly as write will be given it; with expectedRows.",
          ),
          expectedRows: expectedRowsProperty("The expectedRows write will be given; with sql."),
        },
      },
      annotations: { readOnlyHint: true },
    },
    statementClass: "read",
    handler: async (input) => {
      const { executor, binding, database, args, signal, startedAt, clock } =
        input as unknown as PreviewWriteToolInput;
      if ((args.sql === undefined) !== (args.expectedRows === undefined)) {
        throw new ToolInputError("preview_write takes sql and expectedRows together, or neither");
      }
      if (args.sql !== undefined && args.expectedRows !== undefined) {
        prepared(binding, args.sql, args.expectedRows);
      }
      const request = {
        database,
        name: args.name,
        ...(args.schema === undefined ? {} : { schema: args.schema }),
      };
      const preview = await executor.previewWrite(request, { signal, startedAt });
      const { maxRows, previewTokenLifetimeMs = PREVIEW_TOKEN_LIFETIME_MS } = binding.write ?? {};
      if (
        args.sql === undefined ||
        args.expectedRows === undefined ||
        !needsToken(binding, args.expectedRows) ||
        (maxRows !== undefined && args.expectedRows > maxRows)
      ) {
        return preview;
      }
      const { environment } = binding;
      const previewToken = PREVIEW_TOKENS.issue(
        { environment, database, sql: args.sql, expectedRows: args.expectedRows },
        { now: nowOf(clock), lifetimeMs: previewTokenLifetimeMs },
      );
      return { ...preview, previewToken };
    },
  },
  {
    definition: {
      name: "write",
      title: "Run one approved write",
      description:
        "Runs one INSERT, UPDATE, DELETE or MERGE, optionally led by WITH. The server bounds the statement to one target row more than expectedRows, " +
        "runs it in a transaction, and commits only when it affected exactly expectedRows rows; a MERGE counts the rows of all its actions together. " +
        "A person approves every call unless the registration opted out for local environments only. " +
        "Refused unless this registration was started with --write and a write login. " +
        "Returns outcome committed and rowCount, or an error whose code is the outcome: rolled-back-count-mismatch names both counts, " +
        "unknown means the batch was sent and whether it committed is not known, so read the table before trying again. " +
        "An OUTPUT clause, a TOP on the statement, a batch and SELECT ... INTO are refused, and so is any write while the database has an enabled " +
        "INSTEAD OF trigger for the statement's action, and a write without approval while the server has a linked server. " +
        "A write to an environment that is not local needs the config's audit directory, " +
        "and any write is refused when its audit record cannot be written before it is sent. " +
        "Rows that triggers and cascades change are not counted. Above the environment's write.confirmAbove it needs the previewToken from preview_write.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["sql", "expectedRows"],
        properties: {
          sql: nonEmptyString("The write statement to run."),
          expectedRows: expectedRowsProperty(
            "How many rows of the target table the statement must affect for the write to commit.",
          ),
          environment: environmentProperty,
          database: databaseProperty,
          previewToken: nonEmptyString(
            "The token preview_write returned for this sql and expectedRows, when the environment's write.confirmAbove asks for one.",
          ),
        },
      },
      annotations: { destructiveHint: true },
      _meta: { [REQUIRES_USER_INTERACTION]: true },
    },
    statementClass: "write",
    handler: async (input) => {
      const {
        writeExecutor,
        binding,
        database,
        args,
        signal,
        startedAt,
        client,
        audit,
        clock,
        unapproved = false,
      } = input as unknown as WriteToolInput;
      const { environment } = binding;
      const statement = prepared(binding, args.sql, args.expectedRows);
      acceptClient(
        binding,
        client,
        "write",
        `, and this client ${client === undefined ? "reported no name" : "is not listed"}`,
      );
      requireToken(binding, args);
      requireAudit(binding, audit, "write");
      const sql = statement.terminated ? statement.statement : `${statement.statement}\n;`;
      const capturePlan =
        audit?.beforeImage === undefined
          ? undefined
          : prepareBeforeImageCapture(sql, statement.kind);
      const callId = randomUUID();
      const pendingId = await openRecord(
        audit,
        {
          callId,
          environment,
          database,
          tool: "write",
          statementKind: statement.kind,
          statementText: args.sql,
          keepText: Boolean(binding.audit?.keepText),
          expectedRows: args.expectedRows,
          ...(binding.expect === undefined ? {} : { serverIdentity: { ...binding.expect } }),
        },
        "write",
      );
      try {
        takeToken(binding, database, args, nowOf(clock));
      } catch (error: unknown) {
        await closeRecord(audit, pendingId, { outcome: "failed-before-send" });
        throw error;
      }
      const beforeImage = buildBeforeImageOption({
        capturePlan,
        pendingId,
        callId,
        environment,
        database,
        kind: statement.kind,
        audit,
      });
      const result = await executeWriteCall({
        writeExecutor,
        audit,
        pendingId,
        request: {
          database,
          sql,
          expectedRows: args.expectedRows,
          kind: statement.kind,
          unapproved,
          ...(beforeImage === undefined ? {} : { beforeImage }),
        },
        options: { signal, startedAt },
      });
      return finalizeWriteOutcome({ audit, pendingId, result });
    },
  },
];

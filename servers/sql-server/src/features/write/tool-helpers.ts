import { WRITE_MAX_ROWS_CEILING } from "../../kernel/config/semantics.ts";
import type { EnvironmentBinding } from "../../kernel/config/types.ts";
import { type AuditSink, closeRecord } from "../../kernel/policy/audited-call.ts";
import { ToolInputError } from "../../kernel/policy/refusals.ts";
import type { WriteOperations } from "./operations.ts";
import { createPreviewTokens } from "./preview-token.ts";
import type { WriteKind } from "./sql.ts";
import { type BeforeImageCapturePlan, prepareWrite } from "./statement.ts";
import type {
  BeforeImageOption,
  SavedBeforeImage,
  WriteCallOptions,
  WriteOutcomeResult,
  WriteRequest,
} from "./write-outcomes.ts";

export interface WriteAuditSink extends AuditSink {
  beforeImage?(fields: Record<string, unknown>): Promise<SavedBeforeImage>;
  pruneBeforeImages?(options?: { readonly daily?: boolean }): Promise<unknown>;
}

export interface WallClock {
  now(): number;
}

export interface WriteToolArgs {
  readonly sql: string;
  readonly expectedRows: number;
  readonly previewToken?: string;
}

export const expectedRowsProperty = (description: string) => ({
  type: "integer" as const,
  minimum: 0,
  maximum: WRITE_MAX_ROWS_CEILING,
  description,
});

export const PREVIEW_TOKENS = createPreviewTokens();
export const nowOf = (clock: WallClock | undefined): number => clock?.now() ?? Date.now();

export function prepared(binding: EnvironmentBinding, sql: string, expectedRows: number) {
  const verdict = prepareWrite(sql, { expectedRows });
  if (!verdict.ok) {
    throw new ToolInputError(`the write reject list refused the statement: ${verdict.reason}`, {
      code: "statement-refused",
      environment: binding.environment,
    });
  }
  return verdict;
}

export const needsToken = (binding: EnvironmentBinding, expectedRows: number): boolean =>
  binding.write?.confirmAbove !== undefined && expectedRows > binding.write.confirmAbove;

export function requireToken(binding: EnvironmentBinding, args: WriteToolArgs): void {
  if (!needsToken(binding, args.expectedRows) || args.previewToken !== undefined) {
    return;
  }
  throw new ToolInputError(
    `environment ${binding.environment} asks for a preview token for a write above ${binding.write?.confirmAbove} rows (write.confirmAbove)`,
    { code: "preview-token-required", environment: binding.environment },
  );
}

export function takeToken(
  binding: EnvironmentBinding,
  database: string,
  args: WriteToolArgs,
  now: number,
): void {
  const { environment } = binding;
  if (!needsToken(binding, args.expectedRows)) {
    return;
  }
  const verdict = PREVIEW_TOKENS.take(
    args.previewToken,
    { environment, database, sql: args.sql, expectedRows: args.expectedRows },
    { now },
  );
  if (verdict === "expired") {
    throw new ToolInputError("the preview token is past its lifetime", {
      code: "preview-token-expired",
      environment,
    });
  }
  if (verdict !== "ok") {
    throw new ToolInputError(
      "the preview token is not one issued for this environment, database, sql and expectedRows, or it was used",
      { code: "preview-token-mismatch", environment },
    );
  }
}

export function buildBeforeImageOption({
  capturePlan,
  pendingId,
  callId,
  environment,
  database,
  kind,
  audit,
}: {
  readonly capturePlan: BeforeImageCapturePlan | undefined;
  readonly pendingId: string | undefined;
  readonly callId: string;
  readonly environment: string;
  readonly database: string;
  readonly kind: WriteKind;
  readonly audit: WriteAuditSink | undefined;
}): BeforeImageOption | undefined {
  const saveBeforeImage = audit?.beforeImage;
  if (capturePlan === undefined || pendingId === undefined || saveBeforeImage === undefined) {
    return undefined;
  }
  return {
    ...capturePlan,
    save: ({ columns, rows, actions }) =>
      saveBeforeImage({
        pendingId,
        callId,
        environment,
        database,
        statementKind: kind,
        columns,
        rows,
        ...(actions === undefined ? {} : { actions }),
      }),
  };
}

export async function executeWriteCall({
  writeExecutor,
  audit,
  pendingId,
  request,
  options,
}: {
  readonly writeExecutor: WriteOperations;
  readonly audit: WriteAuditSink | undefined;
  readonly pendingId: string | undefined;
  readonly request: WriteRequest;
  readonly options: WriteCallOptions;
}): Promise<WriteOutcomeResult> {
  try {
    return await writeExecutor.write(request, options);
  } catch (error: unknown) {
    const cancelled =
      typeof error === "object" &&
      error !== null &&
      Boolean((error as { readonly cancelled?: unknown }).cancelled);
    await closeRecord(
      audit,
      pendingId,
      cancelled ? { outcome: "failed-before-send", cancelled } : { outcome: "unknown" },
    );
    throw error;
  }
}

export async function finalizeWriteOutcome({
  audit,
  pendingId,
  result,
}: {
  readonly audit: WriteAuditSink | undefined;
  readonly pendingId: string | undefined;
  readonly result: WriteOutcomeResult;
}) {
  const recorded = await closeRecord(audit, pendingId, {
    outcome: result.outcome,
    ...(result.rowCount === undefined ? {} : { actualRows: result.rowCount }),
    ...(result.beforeImage === undefined
      ? {}
      : { beforeImage: result.beforeImage, beforeImageRows: result.beforeImageRows }),
  });
  if (result.beforeImage !== undefined) {
    void audit?.pruneBeforeImages?.({ daily: true }).catch(() => undefined);
  }
  if (result.outcome === "committed") {
    return {
      committed: true,
      outcome: "committed",
      rowCount: result.rowCount,
      ...(recorded ? {} : { auditFailed: true }),
    };
  }
  if (!recorded) {
    result.error.auditFailed = true;
  }
  throw result.error;
}

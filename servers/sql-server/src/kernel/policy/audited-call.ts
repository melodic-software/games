import { ToolInputError } from "./refusals.ts";

export interface AcceptedClientsBinding {
  readonly environment: string;
  readonly acceptedClients?: readonly string[] | undefined;
}

export interface AuditLocalBinding {
  readonly environment: string;
  readonly local?: boolean | undefined;
}

export interface AuditPendingFields {
  readonly environment: string;
  readonly [key: string]: unknown;
}

export interface AuditSink {
  pending(fields: AuditPendingFields): Promise<{ readonly id: string }>;
  outcome(fields: Readonly<Record<string, unknown>>): Promise<unknown>;
}

interface PendingErrorShape {
  readonly pendingId?: string;
  readonly message?: string;
}

const errorDetail = (error: unknown): PendingErrorShape =>
  typeof error === "object" && error !== null ? (error as PendingErrorShape) : {};

export function acceptClient(
  { environment, acceptedClients }: AcceptedClientsBinding,
  client: string | undefined,
  kind: string,
  detail = "",
): void {
  if (acceptedClients === undefined || (client !== undefined && acceptedClients.includes(client))) {
    return;
  }
  throw new ToolInputError(
    `environment ${environment} takes ${kind}s only from the clients its acceptedClients lists${detail}`,
    { code: "client-not-accepted", environment },
  );
}

export function requireAudit(
  { environment, local }: AuditLocalBinding,
  audit: AuditSink | undefined,
  kind: string,
): void {
  if (audit !== undefined || local) {
    return;
  }
  throw new ToolInputError(
    `environment ${environment} does not declare local true, so its ${kind}s need an audit directory (audit.dir), and the config names none`,
    { code: "audit-unavailable", environment },
  );
}

export async function openRecord(
  audit: AuditSink | undefined,
  fields: AuditPendingFields,
  kind: string,
): Promise<string | undefined> {
  if (audit === undefined) {
    return undefined;
  }
  try {
    return (await audit.pending(fields)).id;
  } catch (error) {
    const { pendingId, message } = errorDetail(error);
    if (pendingId !== undefined) {
      await audit.outcome({ pendingId, outcome: "failed-before-send" }).catch(() => {});
    }
    throw new ToolInputError(
      `the audit sink could not record the ${kind}, so nothing was sent: ${message ?? "unknown failure"}`,
      { code: "audit-unavailable", environment: fields.environment },
    );
  }
}

export async function closeRecord(
  audit: AuditSink | undefined,
  pendingId: string | undefined,
  fields: Readonly<Record<string, unknown>>,
): Promise<boolean> {
  if (audit === undefined) {
    return true;
  }
  try {
    await audit.outcome({ pendingId, ...fields });
    return true;
  } catch {
    return false;
  }
}

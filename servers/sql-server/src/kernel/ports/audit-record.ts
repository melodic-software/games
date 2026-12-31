import { tokenize } from "../policy/statement.mjs";
import { isPlainObject } from "../policy/values.mjs";

export interface ServerIdentity {
  readonly serverName?: string;
  readonly engineEdition?: number;
}

export interface SqlErrorDetail {
  readonly number: number;
  readonly state: number;
  readonly class: number;
}

export interface PendingRecordInput {
  readonly callId: string;
  readonly environment: string;
  readonly database: string;
  readonly tool: string;
  readonly statementKind: string;
  readonly statementText: string;
  readonly keepText?: boolean;
  readonly expectedRows?: number;
  readonly serverIdentity?: ServerIdentity;
  readonly dryRunId?: string;
}

export interface PendingRecord extends PendingRecordInput {
  readonly keepText: boolean;
}

export interface OutcomeRecordInput {
  readonly pendingId: string;
  readonly outcome: string;
  readonly actualRows?: number;
  readonly sqlError?: SqlErrorDetail;
  readonly cancelled?: boolean;
  readonly beforeImage?: string;
  readonly beforeImageRows?: number;
}

export interface OutcomeRecord extends OutcomeRecordInput {
  readonly cancelled: boolean;
}

export type BeforeImageKind = "UPDATE" | "DELETE" | "MERGE";
export type BeforeImageAction = "UPDATE" | "DELETE";

export interface BeforeImageRecordInput {
  readonly pendingId: string;
  readonly callId: string;
  readonly environment: string;
  readonly database: string;
  readonly statementKind: BeforeImageKind;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
  readonly actions?: readonly BeforeImageAction[];
}

export type BeforeImageRecord = Readonly<BeforeImageRecordInput>;

export type TextDroppedFlag = "keepText" | "scripts.keepText";

export interface TextDroppedRecordInput {
  readonly environment: string;
  readonly flag: TextDroppedFlag;
  readonly configFingerprint: string;
}

export type TextDroppedRecord = Readonly<TextDroppedRecordInput>;

export interface AuditUnavailableOptions {
  readonly cause?: unknown;
  readonly pendingId?: string;
}

interface FieldSpec {
  readonly test: (value: unknown) => boolean;
  readonly required?: boolean;
  readonly fallback?: unknown;
}

const LITERAL_PLACEHOLDERS: Readonly<Record<string, string>> = {
  string: "?string",
  number: "?number",
};

export function statementShape(text: unknown): string {
  let tokens: ReturnType<typeof tokenize>;
  try {
    tokens = tokenize(String(text));
  } catch {
    return JSON.stringify(["unlexable"]);
  }
  return JSON.stringify(
    tokens.map(({ kind, value }) => [kind, LITERAL_PLACEHOLDERS[kind] ?? value]),
  );
}

const isString = (value: unknown): value is string => typeof value === "string";
const isNonEmptyString = (value: unknown): value is string => isString(value) && value !== "";
const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));

const LOWER_NAME = /^[a-z][a-z0-9_]*$/u;
const UPPER_WORD = /^[A-Z][A-Z_]*$/u;
const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

const isServerIdentity = (value: unknown): value is ServerIdentity =>
  isPlainObject(value) &&
  hasOnly(value, ["serverName", "engineEdition"]) &&
  (value.serverName !== undefined || value.engineEdition !== undefined) &&
  (value.serverName === undefined || isString(value.serverName)) &&
  (value.engineEdition === undefined || Number.isInteger(value.engineEdition));

const isSqlError = (value: unknown): value is SqlErrorDetail =>
  isPlainObject(value) &&
  hasOnly(value, ["number", "state", "class"]) &&
  ["number", "state", "class"].every((key) => Number.isInteger(value[key]));

const PENDING_FIELDS: Readonly<Record<string, FieldSpec>> = {
  callId: { test: isNonEmptyString, required: true },
  environment: { test: isString, required: true },
  database: { test: isString, required: true },
  tool: { test: (value) => isString(value) && LOWER_NAME.test(value), required: true },
  statementKind: { test: (value) => isString(value) && UPPER_WORD.test(value), required: true },
  statementText: { test: isString, required: true },
  keepText: { test: isBoolean, fallback: false },
  expectedRows: { test: isCount },
  serverIdentity: { test: isServerIdentity },
  dryRunId: { test: isNonEmptyString },
};

const OUTCOME_FIELDS: Readonly<Record<string, FieldSpec>> = {
  pendingId: { test: isNonEmptyString, required: true },
  outcome: { test: (value) => isString(value) && KEBAB.test(value), required: true },
  actualRows: { test: isCount },
  sqlError: { test: isSqlError },
  cancelled: { test: isBoolean, fallback: false },
  beforeImage: { test: isNonEmptyString },
  beforeImageRows: { test: isCount },
};

const BEFORE_IMAGE_KINDS = new Set<string>(["UPDATE", "DELETE", "MERGE"]);
const BEFORE_IMAGE_ACTIONS = new Set<string>(["UPDATE", "DELETE"]);
const SAFE_ID = /^[A-Za-z0-9_-]+$/u;
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);
const isRowMatrix = (value: unknown): value is unknown[][] =>
  Array.isArray(value) && value.every(Array.isArray);
const isActionList = (value: unknown): value is BeforeImageAction[] =>
  Array.isArray(value) &&
  value.every((action) => isString(action) && BEFORE_IMAGE_ACTIONS.has(action));

const BEFORE_IMAGE_FIELDS: Readonly<Record<string, FieldSpec>> = {
  pendingId: { test: (value) => isNonEmptyString(value) && SAFE_ID.test(value), required: true },
  callId: { test: isNonEmptyString, required: true },
  environment: { test: isString, required: true },
  database: { test: isString, required: true },
  statementKind: {
    test: (value) => isString(value) && BEFORE_IMAGE_KINDS.has(value),
    required: true,
  },
  columns: { test: isStringArray, required: true },
  rows: { test: isRowMatrix, required: true },
  actions: { test: isActionList },
};

function assertKnownFields(
  kind: string,
  schema: Readonly<Record<string, FieldSpec>>,
  fields: unknown,
): asserts fields is Record<string, unknown> {
  if (!isPlainObject(fields)) {
    throw new TypeError(`an audit ${kind} record must be an object`);
  }
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(schema, key)) {
      throw new TypeError(`an audit ${kind} record has no field "${key}"`);
    }
  }
}

function resolveFieldValue(
  kind: string,
  key: string,
  { test, required, fallback }: FieldSpec,
  value: unknown,
): unknown {
  if (value === undefined) {
    if (required) {
      throw new TypeError(`an audit ${kind} record needs the field "${key}"`);
    }
    return fallback;
  }
  if (!test(value)) {
    throw new TypeError(`the audit ${kind} record field "${key}" has the wrong type or form`);
  }
  return isPlainObject(value) ? Object.freeze({ ...value }) : value;
}

function build<T>(
  kind: string,
  schema: Readonly<Record<string, FieldSpec>>,
  fields: unknown,
): Readonly<T> {
  assertKnownFields(kind, schema, fields);
  const record: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(schema)) {
    const resolved = resolveFieldValue(kind, key, spec, fields[key]);
    if (resolved !== undefined) {
      record[key] = resolved;
    }
  }
  return Object.freeze(record as T);
}

export const pendingRecord = (fields: PendingRecordInput): Readonly<PendingRecord> =>
  build<PendingRecord>("pending", PENDING_FIELDS, fields);

export const outcomeRecord = (fields: OutcomeRecordInput): Readonly<OutcomeRecord> =>
  build<OutcomeRecord>("outcome", OUTCOME_FIELDS, fields);

export function beforeImageRecord(fields: BeforeImageRecordInput): BeforeImageRecord {
  const record = build<BeforeImageRecord>("before-image", BEFORE_IMAGE_FIELDS, fields);
  if (record.actions !== undefined && record.actions.length !== record.rows.length) {
    throw new TypeError('the audit before-image record field "actions" must match the row count');
  }
  return record;
}

const TEXT_DROPPED_FIELDS: Readonly<Record<string, FieldSpec>> = {
  environment: { test: isString, required: true },
  flag: { test: (value) => value === "keepText" || value === "scripts.keepText", required: true },
  configFingerprint: {
    test: (value) => isString(value) && /^sha256:[0-9a-f]{64}$/u.test(value),
    required: true,
  },
};

export const textDroppedRecord = (fields: TextDroppedRecordInput): TextDroppedRecord =>
  build<TextDroppedRecord>("text-dropped", TEXT_DROPPED_FIELDS, fields);

export class AuditUnavailableError extends Error {
  readonly code = "audit-unavailable";
  readonly causeClass: string;
  declare readonly pendingId?: string;

  constructor(causeClass: string, dir: string, { cause, pendingId }: AuditUnavailableOptions = {}) {
    super(
      `the audit directory ${dir} cannot record: ${causeClass}`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "AuditUnavailableError";
    this.causeClass = causeClass;
    if (pendingId !== undefined) {
      this.pendingId = pendingId;
    }
  }
}

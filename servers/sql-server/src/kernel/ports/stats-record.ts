import { isPlainObject } from "../policy/values.mjs";

export type StatsFieldType = "name" | "number" | "boolean";

export interface StatsRecord {
  readonly client?: string;
  readonly tool?: string;
  readonly environment?: string;
  readonly outcome?: string;
  readonly durationMs?: number;
  readonly rows?: number;
  readonly truncated?: boolean;
  readonly inFlight?: number;
  readonly poolsOpen?: number;
}

export const STATS_FIELDS = Object.freeze({
  client: "name",
  tool: "name",
  environment: "name",
  outcome: "name",
  durationMs: "number",
  rows: "number",
  truncated: "boolean",
  inFlight: "number",
  poolsOpen: "number",
} as const satisfies Record<keyof StatsRecord, StatsFieldType>);

const NAME = /^(?:[A-Za-z_][A-Za-z0-9_]*|[a-z0-9][a-z0-9-]*)$/u;
const MAX_NAME_LENGTH = 64;

function allowed(type: StatsFieldType, value: unknown): boolean {
  if (type === "name") {
    return typeof value === "string" && value.length <= MAX_NAME_LENGTH && NAME.test(value);
  }
  return typeof value === type && (type !== "number" || Number.isFinite(value));
}

export function statsRecord(fields: unknown): Readonly<StatsRecord> {
  const record: Record<string, unknown> = {};
  if (isPlainObject(fields)) {
    for (const [key, type] of Object.entries(STATS_FIELDS) as [
      keyof StatsRecord,
      StatsFieldType,
    ][]) {
      if (Object.hasOwn(fields, key) && allowed(type, fields[key])) {
        record[key] = fields[key];
      }
    }
  }
  return Object.freeze(record as StatsRecord);
}

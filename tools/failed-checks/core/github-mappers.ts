import type { CheckRunSummary, WorkflowJobRecord } from "./ports.ts";

export const FAILED_CONCLUSIONS: ReadonlySet<string> = new Set([
  "failure",
  "timed_out",
  "cancelled",
  "action_required",
  "startup_failure",
  "stale",
]);

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const strOf = (v: unknown): string => (typeof v === "string" ? v : "");
const numOf = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

export function toCheckRunSummaries(rows: readonly unknown[]): readonly CheckRunSummary[] {
  return rows.flatMap((row): readonly CheckRunSummary[] => {
    if (!isRecord(row)) {
      return [];
    }
    const id = numOf(row.id);
    const name = strOf(row.name);
    if (id === undefined || name.length === 0) {
      return [];
    }
    const annotationsCount = isRecord(row.output) ? (numOf(row.output.annotations_count) ?? 0) : 0;
    const conclusion = typeof row.conclusion === "string" ? row.conclusion : null;
    return [{ id, name, status: strOf(row.status), conclusion, annotationsCount }];
  });
}

export function toWorkflowJobRecords(rows: readonly unknown[]): readonly WorkflowJobRecord[] {
  return rows.flatMap((row): readonly WorkflowJobRecord[] => {
    if (!isRecord(row)) {
      return [];
    }
    const id = numOf(row.id);
    const name = strOf(row.name);
    if (id === undefined || name.length === 0) {
      return [];
    }
    const conclusion = typeof row.conclusion === "string" ? row.conclusion : null;
    return [{ id, name, status: strOf(row.status), conclusion }];
  });
}

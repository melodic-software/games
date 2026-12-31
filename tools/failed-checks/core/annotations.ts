import type { AnnotationLevel } from "./policy.ts";

export interface CheckAnnotation {
  readonly checkName: string;
  readonly checkRunId: number;
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly level: AnnotationLevel;
  readonly title: string;
  readonly message: string;
  readonly rawDetails?: string | undefined;
}

const LEVEL_RANK: Readonly<Record<AnnotationLevel, number>> = {
  failure: 0,
  warning: 1,
  notice: 2,
};

export function normalizeAnnotationLevel(raw: string): AnnotationLevel | undefined {
  switch (raw.trim().toLowerCase()) {
    case "failure":
      return "failure";
    case "warning":
      return "warning";
    case "notice":
      return "notice";
    default:
      return undefined;
  }
}

export function parseAnnotationLevelsFlag(raw: string): readonly AnnotationLevel[] | undefined {
  const parts = raw.split(",");
  if (parts.length === 0) {
    return undefined;
  }
  const unique: AnnotationLevel[] = [];
  for (const part of parts) {
    const level = normalizeAnnotationLevel(part);
    if (level === undefined) {
      return undefined;
    }
    if (!unique.includes(level)) {
      unique.push(level);
    }
  }
  return unique;
}

function asNonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function parseSingleAnnotation(
  checkName: string,
  checkRunId: number,
  raw: unknown,
): CheckAnnotation | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const item = raw as Record<string, unknown>;
  const level =
    typeof item.annotation_level === "string"
      ? normalizeAnnotationLevel(item.annotation_level)
      : undefined;
  const message = typeof item.message === "string" ? item.message.trim() : "";
  if (level === undefined || message.length === 0) {
    return undefined;
  }
  const startLine = asNonNegativeInt(item.start_line);
  const endLine = Math.max(startLine, asNonNegativeInt(item.end_line));
  const rawDetails =
    typeof item.raw_details === "string" && item.raw_details.trim().length > 0
      ? item.raw_details.trim()
      : undefined;
  return {
    checkName,
    checkRunId,
    path: typeof item.path === "string" ? item.path : "",
    startLine,
    endLine,
    level,
    title: typeof item.title === "string" ? item.title.trim() : "",
    message,
    ...(rawDetails === undefined ? {} : { rawDetails }),
  };
}

export function parseCheckAnnotations(
  checkName: string,
  checkRunId: number,
  rawItems: readonly unknown[],
): readonly CheckAnnotation[] {
  return rawItems.flatMap((raw) => {
    const parsed = parseSingleAnnotation(checkName, checkRunId, raw);
    return parsed === undefined ? [] : [parsed];
  });
}

export function filterAnnotations(
  items: readonly CheckAnnotation[],
  levels: ReadonlySet<AnnotationLevel>,
): readonly CheckAnnotation[] {
  return items.filter((item) => levels.has(item.level));
}

export function sortAnnotations(items: readonly CheckAnnotation[]): readonly CheckAnnotation[] {
  return [...items].sort(
    (left, right) =>
      left.checkName.localeCompare(right.checkName) ||
      left.path.localeCompare(right.path) ||
      left.startLine - right.startLine ||
      left.endLine - right.endLine ||
      LEVEL_RANK[left.level] - LEVEL_RANK[right.level] ||
      left.message.localeCompare(right.message),
  );
}

export function formatAnnotationsJsonl(items: readonly CheckAnnotation[]): string {
  if (items.length === 0) {
    return "";
  }
  return `${items.map((item) => JSON.stringify(item)).join("\n")}\n`;
}

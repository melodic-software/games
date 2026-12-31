import { type HostIdentity, hostIdentity, type TargetConfig } from "./config-types.ts";

export const MAX_HYGIENE_REPOS = 500;
export const JOURNAL_ERR_CAP = 1000;
export const MAX_RETURNED_TASKS = 100;

export const SYSTEMD_UNIT_TYPES = ["service", "timer", "socket", "path", "scope"] as const;
export type SystemdUnitType = (typeof SYSTEMD_UNIT_TYPES)[number];
export const DEFAULT_SYSTEMD_UNIT_TYPES: readonly SystemdUnitType[] = ["service", "timer"];

export const SYSTEMD_MARKERS = {
  available: "===SYSTEMD_AVAIL===",
  unitTypes: "===SYSTEMD_UNIT_TYPES===",
  timers: "===SYSTEMD_TIMERS===",
  failed: "===SYSTEMD_FAILED===",
  recentErr: "===SYSTEMD_RECENT_ERR===",
} as const;

export const SYSTEMD_JOURNAL_SINCE = "24 hours ago";
export const SYSTEMD_JOURNAL_PRIORITY = "err";
export const SYSTEMD_JOURNAL_OUTPUT_FORMAT = "json";
export const SYSTEMD_JOURNAL_OUTPUT_FIELDS = "PRIORITY";

export interface GoneBranchRepoSummary {
  readonly path: string;
  readonly goneCount: number;
}

export interface GoneBranchesHygiene {
  readonly scannedCount: number;
  readonly totalGoneBranches: number;
  readonly skippedCount: number;
  readonly accessDeniedCount: number;
  readonly failedCount: number;
  readonly unavailableRoot?: string | undefined;
  readonly repos: readonly GoneBranchRepoSummary[];
}

export interface SystemdUserHygiene {
  readonly available: boolean;
  readonly unitTypes?: readonly SystemdUnitType[] | undefined;
  readonly totalTimers: number;
  readonly failedUnitCount: number;
  readonly failedUnits: readonly string[];
  readonly recentFailureCount?: number | undefined;
  readonly recentFailureCapped?: boolean | undefined;
  readonly note?: string | undefined;
}

export interface VhdxFileSummary {
  readonly label: string;
  readonly fileName: string;
  readonly sizeGb: number;
  readonly sparse: boolean;
}

export interface VhdxHygiene {
  readonly totalCount: number;
  readonly totalSizeGb: number;
  readonly files: readonly VhdxFileSummary[];
}

export interface ScheduledTaskSummary {
  readonly name: string;
  readonly path: string;
  readonly state: string;
  readonly lastTaskResult: number;
  readonly lastRunTime?: string | undefined;
  readonly author?: string | undefined;
}

export interface ScheduledTasksHygiene {
  readonly available: boolean;
  readonly totalCount: number;
  readonly runningCount: number;
  readonly unhealthyCount: number;
  readonly tasks: readonly ScheduledTaskSummary[];
  readonly note?: string | undefined;
}

export interface HostHygieneResult extends HostIdentity {
  readonly online: boolean;
  readonly durationMs: number;
  readonly error?: string | undefined;
  readonly systemdUser?: SystemdUserHygiene | undefined;
  readonly vhdx?: VhdxHygiene | undefined;
  readonly scheduledTasks?: ScheduledTasksHygiene | undefined;
  readonly goneBranches?: GoneBranchesHygiene | undefined;
}

export interface PosixGoneAccumulator {
  scannedCount: number;
  totalGoneBranches: number;
  skippedCount: number;
  accessDeniedCount: number;
  failedCount: number;
  unavailableRoot?: string | undefined;
  readonly repos: GoneBranchRepoSummary[];
}

const UNSAFE_FILTER_CHARS = /[\0\r\n]/;

export function isSystemdUnitType(value: string): value is SystemdUnitType {
  return (SYSTEMD_UNIT_TYPES as readonly string[]).includes(value);
}

export function normalizeSystemdUnitTypes(
  input?: readonly SystemdUnitType[],
): readonly SystemdUnitType[] {
  if (input === undefined || input.length === 0) {
    return [...DEFAULT_SYSTEMD_UNIT_TYPES];
  }
  const selected = new Set<SystemdUnitType>(input);
  const normalized = SYSTEMD_UNIT_TYPES.filter((unitType) => selected.has(unitType));
  return normalized.length > 0 ? normalized : [...DEFAULT_SYSTEMD_UNIT_TYPES];
}

export function buildSystemdFailedUnitsArgs(
  unitTypes: readonly SystemdUnitType[],
): readonly string[] {
  const normalized = normalizeSystemdUnitTypes(unitTypes);
  return [
    "--user",
    "list-units",
    "--failed",
    `--type=${normalized.join(",")}`,
    "--no-legend",
    "--no-pager",
    "--plain",
  ];
}

export function buildJournalctlRecentErrorArgs(
  unitTypes: readonly SystemdUnitType[],
): readonly string[] {
  const normalized = normalizeSystemdUnitTypes(unitTypes);
  return [
    "--user",
    "--since",
    SYSTEMD_JOURNAL_SINCE,
    "-p",
    SYSTEMD_JOURNAL_PRIORITY,
    ...normalized.map((unitType) => `--unit=*.${unitType}`),
    "--no-pager",
    "-q",
    "-n",
    String(JOURNAL_ERR_CAP),
    "-o",
    SYSTEMD_JOURNAL_OUTPUT_FORMAT,
    `--output-fields=${SYSTEMD_JOURNAL_OUTPUT_FIELDS}`,
  ];
}

export function sanitizeTaskAuthor(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    return undefined;
  }
  if (UNSAFE_FILTER_CHARS.test(trimmed)) {
    throw new Error("Invalid taskAuthor: contains forbidden control characters.");
  }
  return trimmed;
}

export function offlineHygiene(
  target: TargetConfig,
  durationMs: number,
  error: string,
): HostHygieneResult {
  return { ...hostIdentity(target), online: false, durationMs, error };
}

export function sortGoneRepos(repos: GoneBranchRepoSummary[]): GoneBranchRepoSummary[] {
  repos.sort((a, b) => b.goneCount - a.goneCount || a.path.localeCompare(b.path));
  return repos;
}

export function nonEmptyLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

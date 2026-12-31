import { hostIdentity, type TargetConfig } from "./config-types.ts";
import {
  type GoneBranchesHygiene,
  type GoneBranchRepoSummary,
  type HostHygieneResult,
  type ScheduledTaskSummary,
  type ScheduledTasksHygiene,
  sortGoneRepos,
  type VhdxFileSummary,
  type VhdxHygiene,
} from "./hygiene-types.ts";

interface RawWindowsVhdx {
  label?: string;
  fileName?: string;
  sizeGb?: number;
  sparse?: boolean;
}

interface RawWindowsTask {
  name?: string;
  path?: string;
  state?: string;
  lastTaskResult?: number;
  lastRunTime?: string | null;
  author?: string | null;
}

interface RawWindowsScheduledTasks {
  available?: boolean;
  totalCount?: number;
  runningCount?: number;
  unhealthyCount?: number;
  tasks?: RawWindowsTask | RawWindowsTask[] | null;
  note?: string | null;
}

interface RawWindowsGoneBranches {
  scannedCount?: number;
  totalGoneBranches?: number;
  skippedCount?: number;
  accessDeniedCount?: number;
  failedCount?: number;
  unavailableRoot?: string | null;
  repos?: GoneBranchRepoSummary | GoneBranchRepoSummary[] | null;
}

interface RawWindowsHygiene {
  vhdx?: RawWindowsVhdx | RawWindowsVhdx[] | null;
  scheduledTasks?: RawWindowsScheduledTasks | null;
  goneBranches?: RawWindowsGoneBranches | null;
}

function normalizeArray<T>(raw: T | readonly T[] | null | undefined): readonly T[] {
  if (raw == null) {
    return [];
  }
  return Array.isArray(raw) ? (raw as readonly T[]) : [raw as T];
}

function parseWindowsVhdx(raw: RawWindowsHygiene["vhdx"]): VhdxHygiene {
  const files: VhdxFileSummary[] = [];
  for (const item of normalizeArray(raw)) {
    if (typeof item.fileName !== "string" || item.fileName === "") {
      continue;
    }
    files.push({
      label: typeof item.label === "string" && item.label !== "" ? item.label : item.fileName,
      fileName: item.fileName,
      sizeGb: typeof item.sizeGb === "number" && Number.isFinite(item.sizeGb) ? item.sizeGb : 0,
      sparse: Boolean(item.sparse),
    });
  }
  files.sort((a, b) => b.sizeGb - a.sizeGb || a.label.localeCompare(b.label));
  const totalSizeGb = Math.round(files.reduce((sum, item) => sum + item.sizeGb, 0) * 100) / 100;
  return { totalCount: files.length, totalSizeGb, files };
}

function parseWindowsTask(item: RawWindowsTask): ScheduledTaskSummary | undefined {
  if (typeof item.name !== "string" || item.name === "") {
    return undefined;
  }
  return {
    name: item.name,
    path: typeof item.path === "string" ? item.path : "\\",
    state: typeof item.state === "string" ? item.state : "Unknown",
    lastTaskResult: typeof item.lastTaskResult === "number" ? item.lastTaskResult : 0,
    ...(typeof item.lastRunTime === "string" && item.lastRunTime !== ""
      ? { lastRunTime: item.lastRunTime }
      : {}),
    ...(typeof item.author === "string" && item.author !== "" ? { author: item.author } : {}),
  };
}

function parseWindowsTasks(raw: RawWindowsHygiene["scheduledTasks"]): ScheduledTasksHygiene {
  if (raw == null) {
    return { available: false, totalCount: 0, runningCount: 0, unhealthyCount: 0, tasks: [] };
  }
  const tasks: ScheduledTaskSummary[] = [];
  for (const item of normalizeArray(raw.tasks)) {
    const parsed = parseWindowsTask(item);
    if (parsed !== undefined) {
      tasks.push(parsed);
    }
  }
  const note = typeof raw.note === "string" && raw.note !== "" ? raw.note : undefined;
  return {
    available: raw.available ?? true,
    totalCount: typeof raw.totalCount === "number" ? raw.totalCount : tasks.length,
    runningCount: typeof raw.runningCount === "number" ? raw.runningCount : 0,
    unhealthyCount: typeof raw.unhealthyCount === "number" ? raw.unhealthyCount : 0,
    tasks,
    ...(note === undefined ? {} : { note }),
  };
}

function parseWindowsGone(
  raw: RawWindowsGoneBranches | null | undefined,
): GoneBranchesHygiene | undefined {
  if (raw == null) {
    return undefined;
  }
  const repos: GoneBranchRepoSummary[] = [];
  for (const item of normalizeArray(raw.repos)) {
    if (typeof item.path === "string" && typeof item.goneCount === "number" && item.goneCount > 0) {
      repos.push({ path: item.path, goneCount: item.goneCount });
    }
  }
  return {
    scannedCount: typeof raw.scannedCount === "number" ? raw.scannedCount : 0,
    totalGoneBranches: typeof raw.totalGoneBranches === "number" ? raw.totalGoneBranches : 0,
    skippedCount: typeof raw.skippedCount === "number" ? raw.skippedCount : 0,
    accessDeniedCount: typeof raw.accessDeniedCount === "number" ? raw.accessDeniedCount : 0,
    failedCount: typeof raw.failedCount === "number" ? raw.failedCount : 0,
    ...(typeof raw.unavailableRoot === "string" && raw.unavailableRoot !== ""
      ? { unavailableRoot: raw.unavailableRoot }
      : {}),
    repos: sortGoneRepos(repos),
  };
}

export function parseWindowsHygiene(
  target: TargetConfig,
  hostStdout: string,
  goneStdout: string | undefined,
  durationMs: number,
): HostHygieneResult {
  const parsed = JSON.parse(hostStdout.trim()) as RawWindowsHygiene;
  const rawGone =
    goneStdout === undefined
      ? parsed.goneBranches
      : (JSON.parse(goneStdout.trim()) as RawWindowsGoneBranches);
  const goneBranches = parseWindowsGone(rawGone);
  return {
    ...hostIdentity(target),
    online: true,
    durationMs,
    vhdx: parseWindowsVhdx(parsed.vhdx),
    scheduledTasks: parseWindowsTasks(parsed.scheduledTasks),
    ...(goneBranches === undefined ? {} : { goneBranches }),
  };
}

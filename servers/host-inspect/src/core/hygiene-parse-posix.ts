import { hostIdentity, type TargetConfig, type TargetOs } from "./config-types.ts";
import {
  type GoneBranchesHygiene,
  type HostHygieneResult,
  isSystemdUnitType,
  JOURNAL_ERR_CAP,
  normalizeSystemdUnitTypes,
  type PosixGoneAccumulator,
  SYSTEMD_MARKERS,
  type SystemdUnitType,
  type SystemdUserHygiene,
  sortGoneRepos,
} from "./hygiene-types.ts";

interface SystemdAccumulator {
  available: boolean;
  seen: boolean;
  unitTypes?: readonly SystemdUnitType[] | undefined;
  note?: string | undefined;
  totalTimers: number;
  recentFailureCount?: number | undefined;
  readonly failedUnits: string[];
}

function applyGoneLine(parts: readonly string[], acc: PosixGoneAccumulator): void {
  const repoPath = parts[1] ?? "";
  const status = parts[2] ?? "failed";
  const count = Number(parts[3]) || 0;
  if (repoPath === "") {
    return;
  }
  if (status === "ok") {
    acc.scannedCount += 1;
    if (count > 0) {
      acc.totalGoneBranches += count;
      acc.repos.push({ path: repoPath, goneCount: count });
    }
  } else if (status === "filter") {
    acc.skippedCount += 1;
  } else if (status === "access-denied") {
    acc.accessDeniedCount += 1;
  } else {
    acc.failedCount += 1;
  }
}

function applyPosixHygieneLine(
  line: string,
  systemd: SystemdAccumulator,
  gone: PosixGoneAccumulator,
): void {
  const parts = line.split("\t");
  switch (parts[0]) {
    case SYSTEMD_MARKERS.available:
      systemd.seen = true;
      systemd.available = parts[1] === "1";
      systemd.note = parts[2]?.trim() || undefined;
      break;
    case SYSTEMD_MARKERS.unitTypes: {
      const parsed = (parts[1] ?? "")
        .split(",")
        .map((part) => part.trim())
        .filter(isSystemdUnitType);
      if (parsed.length > 0) {
        systemd.unitTypes = normalizeSystemdUnitTypes(parsed);
      }
      break;
    }
    case SYSTEMD_MARKERS.timers:
      systemd.totalTimers = Number(parts[1]) || 0;
      break;
    case SYSTEMD_MARKERS.failed: {
      const unit = parts[1]?.trim();
      if (unit) {
        systemd.failedUnits.push(unit);
      }
      break;
    }
    case SYSTEMD_MARKERS.recentErr: {
      const count = Number(parts[1]);
      if (Number.isFinite(count)) {
        systemd.recentFailureCount = count;
      }
      break;
    }
    case "===UNAVAILABLE===":
      gone.unavailableRoot = parts[1]?.trim() || undefined;
      break;
    case "===GONE===":
      applyGoneLine(parts, gone);
      break;
    default:
      break;
  }
}

function finalizeSystemdUser(
  os: TargetOs,
  systemd: SystemdAccumulator,
  fallbackUnitTypes: readonly SystemdUnitType[],
): SystemdUserHygiene | undefined {
  if (os !== "linux" || !systemd.seen) {
    return undefined;
  }
  const capped =
    systemd.recentFailureCount !== undefined && systemd.recentFailureCount >= JOURNAL_ERR_CAP;
  const unitTypes = systemd.available ? (systemd.unitTypes ?? fallbackUnitTypes) : undefined;
  return {
    available: systemd.available,
    ...(unitTypes === undefined ? {} : { unitTypes }),
    totalTimers: systemd.totalTimers,
    failedUnitCount: systemd.failedUnits.length,
    failedUnits: systemd.failedUnits,
    ...(systemd.recentFailureCount === undefined
      ? {}
      : { recentFailureCount: systemd.recentFailureCount }),
    ...(capped ? { recentFailureCapped: true } : {}),
    ...(systemd.note === undefined ? {} : { note: systemd.note }),
  };
}

export function parsePosixHygiene(
  target: TargetConfig,
  stdout: string,
  systemdUnitTypes: readonly SystemdUnitType[],
  durationMs: number,
): HostHygieneResult {
  const systemd: SystemdAccumulator = {
    available: false,
    seen: false,
    totalTimers: 0,
    failedUnits: [],
  };
  const gone: PosixGoneAccumulator = {
    scannedCount: 0,
    totalGoneBranches: 0,
    skippedCount: 0,
    accessDeniedCount: 0,
    failedCount: 0,
    repos: [],
  };
  for (const line of stdout.split(/\r?\n/)) {
    applyPosixHygieneLine(line, systemd, gone);
  }
  const systemdUser = finalizeSystemdUser(target.os, systemd, systemdUnitTypes);
  const goneBranches: GoneBranchesHygiene | undefined =
    target.reposRoot === undefined
      ? undefined
      : {
          scannedCount: gone.scannedCount,
          totalGoneBranches: gone.totalGoneBranches,
          skippedCount: gone.skippedCount,
          accessDeniedCount: gone.accessDeniedCount,
          failedCount: gone.failedCount,
          ...(gone.unavailableRoot === undefined ? {} : { unavailableRoot: gone.unavailableRoot }),
          repos: sortGoneRepos(gone.repos),
        };
  return {
    ...hostIdentity(target),
    online: true,
    durationMs,
    ...(systemdUser === undefined ? {} : { systemdUser }),
    ...(goneBranches === undefined ? {} : { goneBranches }),
  };
}

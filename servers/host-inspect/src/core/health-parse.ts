import { type HostIdentity, hostIdentity, type TargetConfig } from "./config-types.ts";

interface MemoryHealth {
  readonly totalMb: number;
  readonly availableMb: number;
  readonly usedPercent: number;
}

export interface DiskHealth {
  readonly mount: string;
  readonly totalGb: number;
  readonly availableGb: number;
  readonly usedPercent: number;
}

export interface BatteryHealth {
  readonly percent: number;
  readonly status: string;
  readonly onAcPower: boolean;
}

export interface HostHealthResult extends HostIdentity {
  readonly online: boolean;
  readonly durationMs: number;
  readonly error?: string | undefined;
  readonly hostname?: string | undefined;
  readonly kernel?: string | undefined;
  readonly uptimeSeconds?: number | undefined;
  readonly cpuCount?: number | undefined;
  readonly loadAvg?: readonly [number, number, number] | undefined;
  readonly cpuLoadPercent?: number | undefined;
  readonly memory?: MemoryHealth | undefined;
  readonly disks?: readonly DiskHealth[] | undefined;
  readonly battery?: BatteryHealth | undefined;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function offlineHealth(
  target: TargetConfig,
  durationMs: number,
  error: string,
): HostHealthResult {
  return { ...hostIdentity(target), online: false, durationMs, error };
}

function parseKeyValues(stdout: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx <= 0) {
      continue;
    }
    map.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
  }
  return map;
}

export function parseDiskLine(raw: string | undefined): DiskHealth | undefined {
  if (raw === undefined || raw === "") {
    return undefined;
  }
  const parts = raw.trim().split(/\s+/);
  if (parts.length < 4) {
    return undefined;
  }
  const totalKb = Number(parts[0]);
  const availKb = Number(parts[2]);
  const pct = Number((parts[3] ?? "").replace("%", ""));
  if (!Number.isFinite(totalKb) || totalKb <= 0 || !Number.isFinite(availKb)) {
    return undefined;
  }
  return {
    mount: "/",
    totalGb: round1(totalKb / (1024 * 1024)),
    availableGb: round1(availKb / (1024 * 1024)),
    usedPercent: Number.isFinite(pct) ? pct : round1(((totalKb - availKb) / totalKb) * 100),
  };
}

function parsePosixMemory(kv: Map<string, string>): MemoryHealth | undefined {
  const totalKb = Number(kv.get("MEM_TOTAL_KB"));
  const availKb = Number(kv.get("MEM_AVAIL_KB"));
  if (!Number.isFinite(totalKb) || totalKb <= 0 || !Number.isFinite(availKb)) {
    return undefined;
  }
  return {
    totalMb: Math.round(totalKb / 1024),
    availableMb: Math.round(availKb / 1024),
    usedPercent: round1(((totalKb - availKb) / totalKb) * 100),
  };
}

export function parsePosixBattery(kv: Map<string, string>): BatteryHealth | undefined {
  const batCapRaw = kv.get("BATTERY_CAPACITY");
  const batCap = batCapRaw !== undefined && batCapRaw !== "" ? Number(batCapRaw) : Number.NaN;
  if (!Number.isFinite(batCap)) {
    return undefined;
  }
  const status = kv.get("BATTERY_STATUS") || "Unknown";
  const acRaw = kv.get("AC_ONLINE");
  const lowered = status.toLowerCase();
  const onAcPower = acRaw === "1" || lowered === "charging" || lowered === "full";
  return { percent: batCap, status, onAcPower };
}

function parseLoadAvg(raw: string | undefined): readonly [number, number, number] | undefined {
  const parts = (raw ?? "").trim().split(/\s+/).slice(0, 3).map(Number);
  if (parts.length !== 3 || !parts.every(Number.isFinite)) {
    return undefined;
  }
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function parsePosixHealth(
  target: TargetConfig,
  stdout: string,
  durationMs: number,
): HostHealthResult {
  const kv = parseKeyValues(stdout);
  const uptimeFirst = Number((kv.get("UPTIME") ?? "").split(/\s+/)[0]);
  const loadAvg = parseLoadAvg(kv.get("LOADAVG"));
  const memory = parsePosixMemory(kv);
  const rootDisk = parseDiskLine(kv.get("DISK_ROOT"));
  const battery = parsePosixBattery(kv);
  const cpuCount = Number(kv.get("CPUS"));

  return {
    ...hostIdentity(target),
    online: true,
    durationMs,
    hostname: kv.get("HOSTNAME") || undefined,
    kernel: kv.get("UNAME") || undefined,
    uptimeSeconds:
      Number.isFinite(uptimeFirst) && uptimeFirst > 0 ? Math.round(uptimeFirst) : undefined,
    cpuCount: Number.isFinite(cpuCount) && cpuCount > 0 ? cpuCount : undefined,
    ...(loadAvg === undefined ? {} : { loadAvg }),
    ...(memory === undefined ? {} : { memory }),
    ...(rootDisk === undefined ? {} : { disks: [rootDisk] }),
    ...(battery === undefined ? {} : { battery }),
  };
}

interface RawWindowsHealth {
  hostname?: string;
  osCaption?: string;
  osVersion?: string;
  uptimeSeconds?: number;
  cpuCount?: number;
  cpuLoadPercent?: number | null;
  memTotalMb?: number;
  memAvailableMb?: number;
  disks?: DiskHealth[] | DiskHealth;
  battery?: BatteryHealth | null;
}

function parseWindowsMemory(parsed: RawWindowsHealth): MemoryHealth | undefined {
  if (
    typeof parsed.memTotalMb !== "number" ||
    parsed.memTotalMb <= 0 ||
    typeof parsed.memAvailableMb !== "number"
  ) {
    return undefined;
  }
  return {
    totalMb: Math.round(parsed.memTotalMb),
    availableMb: Math.round(parsed.memAvailableMb),
    usedPercent: round1(((parsed.memTotalMb - parsed.memAvailableMb) / parsed.memTotalMb) * 100),
  };
}

export function parseWindowsHealth(
  target: TargetConfig,
  stdout: string,
  durationMs: number,
): HostHealthResult {
  const parsed = JSON.parse(stdout.trim()) as RawWindowsHealth;
  const disks =
    parsed.disks === undefined
      ? undefined
      : Array.isArray(parsed.disks)
        ? parsed.disks
        : [parsed.disks];
  const memory = parseWindowsMemory(parsed);
  const kernel = [parsed.osCaption, parsed.osVersion].filter(Boolean).join(" ") || undefined;

  return {
    ...hostIdentity(target),
    online: true,
    durationMs,
    hostname: parsed.hostname,
    kernel,
    uptimeSeconds: parsed.uptimeSeconds,
    cpuCount: parsed.cpuCount,
    ...(typeof parsed.cpuLoadPercent === "number" ? { cpuLoadPercent: parsed.cpuLoadPercent } : {}),
    ...(memory === undefined ? {} : { memory }),
    ...(disks === undefined ? {} : { disks }),
    ...(parsed.battery == null ? {} : { battery: parsed.battery }),
  };
}

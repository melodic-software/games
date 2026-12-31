import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";

import { hostIdentity, type TargetConfig } from "../core/config-types.ts";
import {
  type BatteryHealth,
  type HostHealthResult,
  offlineHealth,
  parseDiskLine,
  parsePosixBattery,
  parsePosixHealth,
  parseWindowsHealth,
  round1,
} from "../core/health-parse.ts";
import {
  type ExecPort,
  type ExecResult,
  execFailed,
  formatExecError,
  nodeExecPort,
} from "./exec.ts";
import { runPowerShellProbe, runRemotePosixProbe, shellSingleQuote } from "./remote-exec.ts";

export interface ProbeHealthOptions {
  readonly exec?: ExecPort | undefined;
}

const LINUX_HEALTH_COMMAND = `sh -c ${shellSingleQuote(
  [
    'printf "HOSTNAME=%s\\n" "$(hostname)"',
    'printf "UNAME=%s\\n" "$(uname -srm)"',
    'printf "UPTIME=%s\\n" "$(cat /proc/uptime 2>/dev/null || echo 0)"',
    'printf "LOADAVG=%s\\n" "$(cat /proc/loadavg 2>/dev/null || echo)"',
    'printf "CPUS=%s\\n" "$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 0)"',
    `awk '/^MemTotal:/{print "MEM_TOTAL_KB="$2}/^MemAvailable:/{print "MEM_AVAIL_KB="$2}' /proc/meminfo 2>/dev/null`,
    `df -Pk / 2>/dev/null | awk 'NR==2{print "DISK_ROOT="$2" "$3" "$4" "$5}'`,
    'for b in /sys/class/power_supply/BAT*; do if [ -d "$b" ]; then printf "BATTERY_CAPACITY=%s\\n" "$(cat "$b/capacity" 2>/dev/null)"; printf "BATTERY_STATUS=%s\\n" "$(cat "$b/status" 2>/dev/null)"; break; fi; done',
    'for a in /sys/class/power_supply/AC* /sys/class/power_supply/ADP*; do if [ -f "$a/online" ]; then printf "AC_ONLINE=%s\\n" "$(cat "$a/online" 2>/dev/null)"; break; fi; done',
  ].join("; "),
)}`;

const DARWIN_HEALTH_SCRIPT = [
  'printf "HOSTNAME=%s\\n" "$(hostname)"',
  'printf "UNAME=%s\\n" "$(uname -srm)"',
  'printf "CPUS=%s\\n" "$(sysctl -n hw.ncpu 2>/dev/null || echo 0)"',
  `printf "LOADAVG=%s\\n" "$(sysctl -n vm.loadavg 2>/dev/null | tr -d '{}')"`,
  `boot=$(sysctl -n kern.boottime 2>/dev/null | awk -F'sec = ' 'NF>1{split($2,a,","); print a[1]}'); now=$(date +%s); [ -n "$boot" ] && printf "UPTIME=%s\\n" $((now - boot))`,
  `total_b=$(sysctl -n hw.memsize 2>/dev/null || echo 0); [ "$total_b" -gt 0 ] 2>/dev/null && printf "MEM_TOTAL_KB=%s\\n" $((total_b / 1024))`,
  `vm_stat 2>/dev/null | awk 'NR==1 && /page size of/{gsub(/[^0-9]/,""); ps=$0} /Pages (free|inactive|speculative):/{gsub(/\\./,"",$NF); avail+=$NF} END{if(ps>0 && avail>0) print "MEM_AVAIL_KB="int((avail*ps)/1024)}'`,
  `df -Pk / 2>/dev/null | awk 'NR==2{print "DISK_ROOT="$2" "$3" "$4" "$5}'`,
  `pmset -g batt 2>/dev/null | awk 'NR==1{ac=(/AC Power/?1:0)} /[0-9]+%/{match($0,/[0-9]+%/); pct=substr($0,RSTART,RLENGTH-1); st=(/discharging/?"Discharging":(/charging/?"Charging":"AC")); print "BATTERY_CAPACITY="pct; print "BATTERY_STATUS="st; print "AC_ONLINE="ac; exit}'`,
].join("; ");

const DARWIN_HEALTH_COMMAND = `sh -c ${shellSingleQuote(DARWIN_HEALTH_SCRIPT)}`;

const WINDOWS_HEALTH_PS = `
$ProgressPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$cpus = @(Get-CimInstance Win32_Processor)
$logical = ($cpus | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum
$load = ($cpus | Measure-Object -Property LoadPercentage -Average).Average
$disks = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Where-Object { $_.Size -gt 0 } | ForEach-Object {
  $tot = [math]::Round($_.Size / 1GB, 2)
  $avail = [math]::Round($_.FreeSpace / 1GB, 2)
  $pct = [math]::Round((($_.Size - $_.FreeSpace) / $_.Size) * 100, 1)
  [pscustomobject]@{ mount = $_.DeviceID; totalGb = $tot; availableGb = $avail; usedPercent = $pct }
})
$bat = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
$batObj = $null
if ($null -ne $bat) {
  $st = [int]$bat.BatteryStatus
  $onAc = ($st -eq 2 -or $st -eq 6 -or $st -eq 7 -or $st -eq 8 -or $st -eq 9)
  $label = if ($st -eq 1) { "Discharging" } elseif ($st -eq 2) { "AC" } elseif ($st -ge 6 -and $st -le 9) { "Charging" } else { "Unknown" }
  $batObj = [pscustomobject]@{ percent = [int]$bat.EstimatedChargeRemaining; status = $label; onAcPower = $onAc }
}
$uptime = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalSeconds)
[pscustomobject]@{
  hostname = $os.CSName
  osCaption = $os.Caption
  osVersion = $os.Version
  uptimeSeconds = $uptime
  cpuCount = [int]$logical
  cpuLoadPercent = if ($null -ne $load) { [math]::Round($load, 1) } else { $null }
  memTotalMb = [math]::Round($os.TotalVisibleMemorySize / 1024, 1)
  memAvailableMb = [math]::Round($os.FreePhysicalMemory / 1024, 1)
  disks = $disks
  battery = $batObj
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

function healthFromExec(
  target: TargetConfig,
  res: ExecResult,
  startedAt: number,
): HostHealthResult {
  const durationMs = Date.now() - startedAt;
  if (execFailed(res)) {
    return offlineHealth(target, durationMs, formatExecError(res));
  }
  return target.os === "windows"
    ? parseWindowsHealth(target, res.stdout, durationMs)
    : parsePosixHealth(target, res.stdout, durationMs);
}

async function readTrimmedOptional(filePath: string): Promise<string | undefined> {
  try {
    return (await readFile(filePath, "utf8")).trim();
  } catch {
    return undefined;
  }
}

async function readLocalLinuxBattery(): Promise<BatteryHealth | undefined> {
  let entries: string[];
  try {
    entries = await readdir("/sys/class/power_supply");
  } catch {
    return undefined;
  }
  const batName = entries.find((e) => e.startsWith("BAT"));
  if (batName === undefined) {
    return undefined;
  }
  const acName = entries.find((e) => e.startsWith("AC") || e.startsWith("ADP"));
  const read = async (supply: string | undefined, attribute: string): Promise<string> =>
    supply === undefined
      ? ""
      : ((await readTrimmedOptional(join("/sys/class/power_supply", supply, attribute))) ?? "");
  return parsePosixBattery(
    new Map([
      ["BATTERY_CAPACITY", await read(batName, "capacity")],
      ["BATTERY_STATUS", await read(batName, "status")],
      ["AC_ONLINE", await read(acName, "online")],
    ]),
  );
}

async function readLocalAvailableMb(): Promise<number> {
  const fallback = Math.round(os.freemem() / (1024 * 1024));
  if (process.platform !== "linux") {
    return fallback;
  }
  const meminfo = await readTrimmedOptional("/proc/meminfo");
  const match = meminfo === undefined ? null : /^MemAvailable:\s+(\d+)/m.exec(meminfo);
  return match?.[1] === undefined ? fallback : Math.round(Number(match[1]) / 1024);
}

async function probeLocalHealth(
  target: TargetConfig,
  exec: ExecPort,
  startedAt: number,
): Promise<HostHealthResult> {
  if (target.os === "windows" && process.platform === "win32") {
    const res = await runPowerShellProbe(exec, target, WINDOWS_HEALTH_PS);
    return healthFromExec(target, res, startedAt);
  }
  if (target.os === "darwin" && process.platform === "darwin") {
    const res = await exec.execFile("sh", ["-c", DARWIN_HEALTH_SCRIPT], {
      timeoutMs: target.timeoutMs,
    });
    return healthFromExec(target, res, startedAt);
  }

  const totalMb = Math.round(os.totalmem() / (1024 * 1024));
  const [availableMb, df, battery] = await Promise.all([
    readLocalAvailableMb(),
    exec.execFile("df", ["-Pk", "/"], { timeoutMs: Math.min(3000, target.timeoutMs) }),
    process.platform === "linux" ? readLocalLinuxBattery() : undefined,
  ]);
  const dfLine =
    df.exitCode === 0
      ? df.stdout.split(/\r?\n/)[1]?.trim().split(/\s+/).slice(1, 5).join(" ")
      : undefined;
  const rootDisk = parseDiskLine(dfLine);
  const load = os.loadavg();
  return {
    ...hostIdentity(target),
    online: true,
    durationMs: Date.now() - startedAt,
    hostname: os.hostname(),
    kernel: `${os.type()} ${os.release()} ${os.arch()}`,
    uptimeSeconds: Math.round(os.uptime()),
    cpuCount: os.cpus().length,
    loadAvg: [round1(load[0] ?? 0), round1(load[1] ?? 0), round1(load[2] ?? 0)],
    memory: {
      totalMb,
      availableMb,
      usedPercent: totalMb > 0 ? round1(((totalMb - availableMb) / totalMb) * 100) : 0,
    },
    ...(rootDisk === undefined ? {} : { disks: [rootDisk] }),
    ...(battery === undefined ? {} : { battery }),
  };
}

export async function probeHostHealth(
  target: TargetConfig,
  options: ProbeHealthOptions = {},
): Promise<HostHealthResult> {
  const exec = options.exec ?? nodeExecPort;
  const startedAt = Date.now();
  try {
    if (target.transport === "local") {
      return await probeLocalHealth(target, exec, startedAt);
    }
    if (target.transport === "wsl-interop" || target.os === "windows") {
      const res = await runPowerShellProbe(exec, target, WINDOWS_HEALTH_PS);
      return healthFromExec(target, res, startedAt);
    }
    const remoteCmd = target.os === "darwin" ? DARWIN_HEALTH_COMMAND : LINUX_HEALTH_COMMAND;
    const res = await runRemotePosixProbe(exec, target, remoteCmd);
    return healthFromExec(target, res, startedAt);
  } catch (error) {
    return offlineHealth(
      target,
      Date.now() - startedAt,
      `Failed to parse health output: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

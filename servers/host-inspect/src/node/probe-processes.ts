import type { TargetConfig } from "../core/config-types.ts";
import {
  DARWIN_PS_ARGS,
  DARWIN_PS_ROW,
  filterAndRankProcesses,
  LINUX_PS_ARGS,
  LINUX_PS_ROW,
  type ProcessFilterOptions,
  type ProcessProbeResult,
  parsePsOutput,
  parseWindowsProcessOutput,
} from "../core/process-parse.ts";
import { withRunningOs } from "./config-loader.ts";
import {
  type ExecPort,
  type ExecResult,
  execFailed,
  formatExecError,
  nodeExecPort,
} from "./exec.ts";
import { runPowerShellProbe, runRemotePosixProbe } from "./remote-exec.ts";

export interface ProbeProcessesOptions extends ProcessFilterOptions {
  readonly exec?: ExecPort | undefined;
}

const WINDOWS_PS_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
$now = Get-Date
$rows = @(Get-Process | ForEach-Object {
  $elapsed = ""
  $elapsedSec = 0
  try {
    if ($null -ne $_.StartTime) {
      $span = $now - $_.StartTime
      $elapsedSec = [math]::Max(1, [double]$span.TotalSeconds)
      $hours = [int][math]::Floor($span.TotalHours)
      $elapsed = "{0:00}:{1:00}:{2:00}" -f $hours, $span.Minutes, $span.Seconds
    }
  } catch {}
  $cpuPct = 0
  try {
    if ($null -ne $_.CPU -and $elapsedSec -gt 0) {
      $cpuPct = [math]::Round(([double]$_.CPU / $elapsedSec) * 100, 1)
    }
  } catch {}
  [pscustomobject]@{
    pid = [int]$_.Id
    name = [string]$_.ProcessName
    cpuPercent = $cpuPct
    memoryMb = [math]::Round($_.WorkingSet64 / 1MB, 1)
    elapsed = $elapsed
  }
})
$rows | ConvertTo-Json -Depth 3 -Compress
`.trim();

async function execProcessProbe(target: TargetConfig, exec: ExecPort): Promise<ExecResult> {
  if (target.transport === "wsl-interop" || target.os === "windows") {
    return await runPowerShellProbe(exec, target, WINDOWS_PS_SCRIPT);
  }
  const psArgs = target.os === "darwin" ? DARWIN_PS_ARGS : LINUX_PS_ARGS;
  if (target.transport === "local") {
    return await exec.execFile("ps", psArgs, { timeoutMs: target.timeoutMs });
  }
  return await runRemotePosixProbe(exec, target, ["ps", ...psArgs].join(" "));
}

export async function probeActiveProcesses(
  configured: TargetConfig,
  options: ProbeProcessesOptions = {},
): Promise<ProcessProbeResult> {
  const target = withRunningOs(configured);
  const exec = options.exec ?? nodeExecPort;
  const startedAt = Date.now();
  const res = await execProcessProbe(target, exec);

  const durationMs = Date.now() - startedAt;
  if (execFailed(res)) {
    return {
      target: target.name,
      online: false,
      durationMs,
      error: formatExecError(res),
      processes: [],
    };
  }

  try {
    const parsed =
      target.os === "windows"
        ? parseWindowsProcessOutput(res.stdout)
        : parsePsOutput(res.stdout, target.os === "darwin" ? DARWIN_PS_ROW : LINUX_PS_ROW);
    return {
      target: target.name,
      online: true,
      durationMs,
      processes: filterAndRankProcesses(parsed, options),
    };
  } catch (error) {
    return {
      target: target.name,
      online: false,
      durationMs,
      error: `Failed to parse process output: ${error instanceof Error ? error.message : String(error)}`,
      processes: [],
    };
  }
}

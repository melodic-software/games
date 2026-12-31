import { MAX_RETURNED_TASKS } from "../core/hygiene-types.ts";

export interface WindowsHostHygieneScriptOptions {
  readonly taskAuthor?: string | undefined;
  readonly includeHealthyTasks: boolean;
  readonly vhdxSearchRoots?: readonly string[] | undefined;
}

export function buildWindowsHostHygieneScript(options: WindowsHostHygieneScriptOptions): string {
  const authorB64 = Buffer.from(options.taskAuthor ?? "", "utf8").toString("base64");
  const extraRootsB64 = Buffer.from(JSON.stringify(options.vhdxSearchRoots ?? []), "utf8").toString(
    "base64",
  );
  const includeHealthy = options.includeHealthyTasks ? "$true" : "$false";

  return `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Continue'
$vhdxSeen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$vhdxFiles = [System.Collections.Generic.List[object]]::new()
function Add-Vhdx([string]$fullPath, [string]$label) {
  if ([string]::IsNullOrWhiteSpace($fullPath)) { return }
  try {
    $resolved = [IO.Path]::GetFullPath($fullPath)
    if (-not $vhdxSeen.Add($resolved)) { return }
    $item = Get-Item -LiteralPath $resolved -Force -ErrorAction Stop
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return }
    $sparse = [bool]($item.Attributes -band [IO.FileAttributes]::SparseFile)
    $vhdxFiles.Add([pscustomobject]@{
      label = $label
      fileName = $item.Name
      sizeGb = [math]::Round($item.Length / 1GB, 2)
      sparse = $sparse
    })
  } catch {}
}
function Scan-VhdxDir([string]$dir, [int]$depth, [string]$labelPrefix, [bool]$allowRootReparse = $false) {
  if ([string]::IsNullOrWhiteSpace($dir) -or $depth -gt 3) { return }
  try {
    $di = Get-Item -LiteralPath $dir -Force -ErrorAction Stop
    if (-not $di.PSIsContainer) { return }
    if (($di.Attributes -band [IO.FileAttributes]::ReparsePoint) -and -not ($allowRootReparse -and $depth -eq 0)) { return }
    foreach ($f in @(Get-ChildItem -LiteralPath $di.FullName -Filter '*.vhdx' -File -ErrorAction SilentlyContinue)) {
      if ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
      Add-Vhdx $f.FullName $labelPrefix
    }
    if ($depth -lt 3) {
      foreach ($sub in @(Get-ChildItem -LiteralPath $di.FullName -Directory -ErrorAction SilentlyContinue)) {
        if ($sub.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        $nextLabel = if ($labelPrefix -ne '') { $labelPrefix + '/' + $sub.Name } else { $sub.Name }
        Scan-VhdxDir $sub.FullName ($depth + 1) $nextLabel $false
      }
    }
  } catch {}
}
try {
  Get-ChildItem -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss' -ErrorAction SilentlyContinue | ForEach-Object {
    $props = Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue
    if ($null -ne $props -and -not [string]::IsNullOrWhiteSpace($props.BasePath)) {
      $bp = ([string]$props.BasePath) -replace '^\\\\\\\\\\?\\\\', ''
      $dist = if (-not [string]::IsNullOrWhiteSpace($props.DistributionName)) { [string]$props.DistributionName } else { $_.PSChildName }
      $cand = Join-Path -Path $bp -ChildPath 'ext4.vhdx'
      if (Test-Path -LiteralPath $cand -PathType Leaf) { Add-Vhdx $cand $dist }
    }
  }
} catch {}
if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
  foreach ($rel in @('wsl', 'Docker\\wsl')) {
    $base = Join-Path -Path $env:LOCALAPPDATA -ChildPath $rel
    Scan-VhdxDir $base 0 ($rel -replace '\\\\', '/') $true
  }
}
if ('${extraRootsB64}' -ne 'W10=') {
  $parsedVhdxRoots = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${extraRootsB64}')) | ConvertFrom-Json
  foreach ($xr in @($parsedVhdxRoots)) {
    $xrStr = [string]$xr
    if (-not [string]::IsNullOrWhiteSpace($xrStr)) {
      $leaf = Split-Path -Path $xrStr.TrimEnd('\\', '/') -Leaf
      Scan-VhdxDir $xrStr 0 $leaf $false
    }
  }
}
$authorFilter = if ('${authorB64}' -ne '') { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${authorB64}')) } else { '' }
$includeHealthy = ${includeHealthy}
$healthyCodes = @(0, 267008, 267009, 267010, 267011)
$tasksAvailable = $true
$tasksNote = $null
$taskTotal = 0
$taskRunning = 0
$taskUnhealthy = 0
$taskList = [System.Collections.Generic.List[object]]::new()
try {
  $allTasks = @(Get-ScheduledTask -ErrorAction Stop)
  foreach ($t in $allTasks) {
    $author = if ($null -ne $t.Author) { [string]$t.Author } else { '' }
    if ($authorFilter -ne '' -and $author.IndexOf($authorFilter, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
    $taskTotal++
    $state = [string]$t.State
    $lastResult = [int64]0
    $lastRun = $null
    try {
      $info = Get-ScheduledTaskInfo -InputObject $t -ErrorAction Stop
      $lastResult = [int64]$info.LastTaskResult
      if ($null -ne $info.LastRunTime -and $info.LastRunTime.Year -gt 1999) {
        $lastRun = $info.LastRunTime.ToUniversalTime().ToString('o')
      }
    } catch {}
    $isRunning = ($state -eq 'Running') -or ($lastResult -eq 267009)
    if ($isRunning) { $taskRunning++ }
    $isUnhealthy = (-not $isRunning) -and ($healthyCodes -notcontains $lastResult)
    if ($isUnhealthy) { $taskUnhealthy++ }
    if (($includeHealthy -or $isUnhealthy) -and $taskList.Count -lt ${MAX_RETURNED_TASKS}) {
      $taskList.Add([pscustomobject]@{
        name = [string]$t.TaskName
        path = [string]$t.TaskPath
        state = $state
        lastTaskResult = $lastResult
        lastRunTime = $lastRun
        author = if ($author -ne '') { $author } else { $null }
      })
    }
  }
} catch {
  $tasksAvailable = $false
  $tasksNote = $_.Exception.Message
}
[pscustomobject]@{
  vhdx = @($vhdxFiles.ToArray())
  scheduledTasks = [pscustomobject]@{
    available = $tasksAvailable
    totalCount = $taskTotal
    runningCount = $taskRunning
    unhealthyCount = $taskUnhealthy
    tasks = @($taskList.ToArray())
    note = $tasksNote
  }
} | ConvertTo-Json -Depth 5 -Compress
`.trim();
}

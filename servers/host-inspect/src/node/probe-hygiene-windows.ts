import type { TargetConfig } from "../core/config-types.ts";
import { parseWindowsHygiene } from "../core/hygiene-parse-windows.ts";
import {
  type HostHygieneResult,
  MAX_HYGIENE_REPOS,
  offlineHygiene,
} from "../core/hygiene-types.ts";
import { type ExecPort, execFailed, formatExecError } from "./exec.ts";
import { MAX_SCAN_DEPTH, SKIP_DIRS } from "./git-discovery.ts";
import { buildWindowsCrossUserGuardSnippet } from "./git-scripts-windows.ts";
import { buildWindowsHostHygieneScript } from "./probe-hygiene-windows-host.ts";
import { quotePowerShellLiteral, runPowerShellProbe } from "./remote-exec.ts";

function buildWindowsGoneCheckFn(allowCrossUser: boolean): string {
  if (!allowCrossUser) {
    return `
function Check-GoneRepo([string]$d) {
  if (-not $hasGit) {
    $script:failed++
    return
  }
  $global:LASTEXITCODE = 1
  $cfgRes = Split-GitOut @(& git --no-optional-locks -C $d config --show-scope --list --includes 2>&1)
  if ($LASTEXITCODE -ne 0) {
    if ($cfgRes.err -match 'dubious ownership|safe\\.directory|permission denied|access is denied') { $script:accessDenied++ } else { $script:failed++ }
    return
  }
  $cfg = $cfgRes.out -join "\`n"
  if ($cfg -match '(?m)^(local|worktree)\\t(filter\\.|lfs\\.extension\\.)') {
    $script:skipped++
    return
  }
  $global:LASTEXITCODE = 1
  $refRes = Split-GitOut @(& git --no-optional-locks -c core.fsmonitor=false -C $d for-each-ref '--format=%(worktreepath)%09%(upstream:track)' refs/heads 2>&1)
  if ($LASTEXITCODE -ne 0) {
    if ($refRes.err -match 'dubious ownership|safe\\.directory|permission denied|access is denied') { $script:accessDenied++ } else { $script:failed++ }
    return
  }
  $script:scanned++
  $gc = 0
  foreach ($rl in $refRes.out) {
    if ($rl -eq "\`t[gone]") { $gc++ }
  }
  if ($gc -gt 0) {
    $script:totalGone += $gc
    $goneRepos.Add([pscustomobject]@{ path = $d; goneCount = $gc })
  }
}`.trim();
  }

  return `
function Check-GoneRepo([string]$d) {
  if (-not $hasGit) {
    $script:failed++
    return
  }
  $xu = New-CrossUserGitEnv $d
  if ($null -eq $xu) {
    $script:skipped++
    return
  }
  $nullDev = if ([IO.Path]::DirectorySeparatorChar -eq [char]92) { 'NUL' } else { '/dev/null' }
  try {
    $env:GIT_CONFIG_NOSYSTEM = '1'
    $env:GIT_CONFIG_GLOBAL = $nullDev
    $env:GIT_DIR = $xu.priv
    $env:GIT_OBJECT_DIRECTORY = $xu.objects
    $global:LASTEXITCODE = 1
    $refRes = Split-GitOut @(& git -c ("safe.directory=" + $xu.safeDir) --no-optional-locks -c core.fsmonitor=false for-each-ref '--format=%(worktreepath)%09%(upstream:track)' refs/heads 2>&1)
    if ($LASTEXITCODE -ne 0) {
      if ($refRes.err -match 'dubious ownership|safe\\.directory|permission denied|access is denied') { $script:accessDenied++ } else { $script:failed++ }
      return
    }
    $script:scanned++
    $gc = 0
    foreach ($rl in $refRes.out) {
      if ($rl -eq "\`t[gone]") { $gc++ }
    }
    if ($gc -gt 0) {
      $script:totalGone += $gc
      $goneRepos.Add([pscustomobject]@{ path = $d; goneCount = $gc })
    }
  } finally {
    $env:GIT_CONFIG_NOSYSTEM = $null
    $env:GIT_CONFIG_GLOBAL = $null
    $env:GIT_DIR = $null
    $env:GIT_OBJECT_DIRECTORY = $null
    Remove-CrossUserGitEnv $xu.priv
  }
}`.trim();
}

function buildWindowsGoneBranchesScript(reposRoot: string, allowCrossUser = false): string {
  const rootLiteral = quotePowerShellLiteral(reposRoot);
  const skipList = [...SKIP_DIRS].map(quotePowerShellLiteral).join(",");
  const crossUserHelper = allowCrossUser ? `${buildWindowsCrossUserGuardSnippet()}\n` : "";
  const checkFn = buildWindowsGoneCheckFn(allowCrossUser);
  return `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Continue'
$env:GIT_NO_LAZY_FETCH = '1'
$env:LC_ALL = 'C'
$reposRoot = ${rootLiteral}
$skip = @(${skipList})
$goneRepos = [System.Collections.Generic.List[object]]::new()
$script:scanned = 0
$script:totalGone = 0
$script:skipped = 0
$script:accessDenied = 0
$script:failed = 0
$script:walkCount = 0
$unavailableRoot = $null
$seenRepos = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$hasGit = $null -ne (Get-Command git -ErrorAction SilentlyContinue)
${crossUserHelper}function Split-GitOut([object[]]$raw) {
  $out = @($raw | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
  $err = @($raw | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { $_.ToString() }) -join "\`n"
  return [pscustomobject]@{ out = $out; err = $err }
}
${checkFn}
function Walk-HygieneDir([string]$dir, [int]$depth) {
  if ($script:walkCount -ge ${MAX_HYGIENE_REPOS}) { return }
  $gitPath = Join-Path -Path $dir -ChildPath '.git'
  if (Test-Path -LiteralPath $gitPath) {
    if ((Test-Path -LiteralPath $gitPath -PathType Container) -and $seenRepos.Add($dir)) {
      $script:walkCount++
      Check-GoneRepo $dir
    }
    return
  }
  if ($depth -ge ${MAX_SCAN_DEPTH}) { return }
  Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    if ($script:walkCount -ge ${MAX_HYGIENE_REPOS}) { return }
    if ($_.Name.StartsWith('.') -or ($skip -contains $_.Name)) { return }
    if ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { return }
    Walk-HygieneDir $_.FullName ($depth + 1)
  }
}
if (-not (Test-Path -LiteralPath $reposRoot -PathType Container)) {
  $unavailableRoot = $reposRoot
} else {
  Walk-HygieneDir $reposRoot 0
}
[pscustomobject]@{
  scannedCount = $script:scanned
  totalGoneBranches = $script:totalGone
  skippedCount = $script:skipped
  accessDeniedCount = $script:accessDenied
  failedCount = $script:failed
  unavailableRoot = $unavailableRoot
  repos = @($goneRepos.ToArray())
} | ConvertTo-Json -Depth 4 -Compress
`.trim();
}

export async function probeWindowsHygiene(
  target: TargetConfig,
  exec: ExecPort,
  options: { readonly taskAuthor?: string | undefined; readonly includeHealthyTasks: boolean },
  startedAt: number,
): Promise<HostHygieneResult> {
  const hostScript = buildWindowsHostHygieneScript({
    taskAuthor: options.taskAuthor,
    includeHealthyTasks: options.includeHealthyTasks,
    vhdxSearchRoots: target.vhdxSearchRoots,
  });
  const allowCrossUser = Boolean(target.allowCrossUserGitRepos);
  const [hostRes, goneRes] = await Promise.all([
    runPowerShellProbe(exec, target, hostScript),
    target.reposRoot === undefined
      ? undefined
      : runPowerShellProbe(
          exec,
          target,
          buildWindowsGoneBranchesScript(target.reposRoot, allowCrossUser),
        ),
  ]);
  const durationMs = Date.now() - startedAt;
  if (execFailed(hostRes)) {
    return offlineHygiene(target, durationMs, formatExecError(hostRes));
  }
  if (goneRes !== undefined && execFailed(goneRes)) {
    const partial = parseWindowsHygiene(target, hostRes.stdout, undefined, durationMs);
    return { ...partial, error: `Gone-branch scan failed: ${formatExecError(goneRes)}` };
  }
  return parseWindowsHygiene(target, hostRes.stdout, goneRes?.stdout, durationMs);
}

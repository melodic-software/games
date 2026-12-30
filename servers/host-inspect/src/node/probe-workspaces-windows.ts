import { BARE_CANDIDATE, GIT_FATAL_EXIT } from "../core/git-policy-constants.ts";
import { TRUNCATED_MARKER } from "../core/porcelain.ts";
import { MAX_SCAN_DEPTH, SKIP_DIRS } from "./git-discovery.ts";
import { buildWindowsCrossUserGuardSnippet } from "./git-scripts-windows.ts";
import {
  buildWindowsBareCheckoutHelpers,
  buildWindowsOriginUrlPsHelper,
} from "./git-scripts-windows-helpers.ts";
import { quotePowerShellLiteral } from "./remote-exec.ts";

function buildWindowsDirtyCountStatement(dirtyPathLimit: number | undefined): string {
  if (dirtyPathLimit === undefined) {
    return "$dc++";
  }
  return `$dc++; if ($dc -le ${dirtyPathLimit}) { Write-Output ("===DIRTY===\`t" + $d + "\`t" + $ln) }`;
}

function buildWindowsWorkspaceInspectFn(
  allowCrossUser: boolean,
  dirtyPathLimit: number | undefined,
): string {
  const countDirty = buildWindowsDirtyCountStatement(dirtyPathLimit);
  if (!allowCrossUser) {
    return `
function Inspect-Repo([string]$d, [string]$wt) {
  if (-not $hasGit) {
    Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`tgit-not-found\`t\`t\`t0\`t0\`t0\`t")
    return
  }
  $global:LASTEXITCODE = 1
  $cfgRes = Split-GitOutput @(& git --no-optional-locks -C $d config --show-scope --list --includes 2>&1)
  if ($LASTEXITCODE -ne 0) {
    $kind = if ($cfgRes.err -match 'dubious ownership|safe\\.directory|permission denied|access is denied') { 'access-denied' } else { 'config-exit-' + $LASTEXITCODE }
    Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`t" + $kind + "\`t\`t\`t0\`t0\`t0\`t")
    return
  }
  $cfg = $cfgRes.out -join "\`n"
  $slug = Get-OriginUrlFromCfgLines $cfgRes.out
  if ($cfg -match '(?m)^(local|worktree)\\t(filter\\.|lfs\\.extension\\.)') {
    Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`tfilter\`t\`t\`t0\`t0\`t0\`t\`t" + $slug)
    return
  }
  $global:LASTEXITCODE = 1
  $stRes = Split-GitOutput @(& git --no-optional-locks -c core.fsmonitor=false -c core.quotePath=true -C $d status --porcelain=v2 --branch --ignore-submodules=all 2>&1)
  if ($LASTEXITCODE -ne 0) {
    $kind = 'exit-' + $LASTEXITCODE
    if ($stRes.err -match 'dubious ownership|safe\\.directory|permission denied|access is denied') { $kind = 'access-denied' }
    elseif ($LASTEXITCODE -eq ${GIT_FATAL_EXIT}) {
      $scope = Get-BareScope -C $d
      if ($scope) { Write-BareCheckout $scope; return }
    }
    Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`t" + $kind + "\`t\`t\`t0\`t0\`t0\`t")
    return
  }
  $b = '(unknown)'; $u = ''; $a = 0; $bh = 0; $dc = 0
  foreach ($ln in $stRes.out) {
    if ($ln.StartsWith('# branch.head ')) { $b = $ln.Substring(14).Trim() }
    elseif ($ln.StartsWith('# branch.upstream ')) { $u = $ln.Substring(18).Trim() }
    elseif ($ln -match '^# branch\\.ab \\+(\\d+)\\s+-(\\d+)') { $a = [int]$Matches[1]; $bh = [int]$Matches[2] }
    elseif (-not $ln.StartsWith('#') -and $ln.Trim() -ne '') { ${countDirty} }
  }
  $gone = ''
  if ($wt -eq '0') {
    $global:LASTEXITCODE = 1
    $refLines = @(& git --no-optional-locks -c core.fsmonitor=false -C $d for-each-ref '--format=%(worktreepath)%09%(upstream:track)' refs/heads 2>$null)
    if ($LASTEXITCODE -eq 0) {
      $gc = 0
      foreach ($rl in $refLines) {
        if ([string]$rl -eq "\`t[gone]") { $gc++ }
      }
      $gone = [string]$gc
    }
  }
  Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`tok\`t" + $b + "\`t" + $u + "\`t" + $a + "\`t" + $bh + "\`t" + $dc + "\`t" + $gone + "\`t" + $slug)
}`.trim();
  }

  return `
function Inspect-Repo([string]$d, [string]$wt) {
  if (-not $hasGit) {
    Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`tgit-not-found\`t\`t\`t0\`t0\`t0\`t")
    return
  }
  $xu = New-CrossUserGitEnv $d
  if ($null -eq $xu) {
    Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`tunsafe-config\`t\`t\`t0\`t0\`t0\`t")
    return
  }
  $nullDev = if ([IO.Path]::DirectorySeparatorChar -eq [char]92) { 'NUL' } else { '/dev/null' }
  try {
    $env:GIT_CONFIG_NOSYSTEM = '1'
    $env:GIT_CONFIG_GLOBAL = $nullDev
    $env:GIT_DIR = $xu.priv
    $env:GIT_OBJECT_DIRECTORY = $xu.objects
    $env:GIT_INDEX_FILE = $xu.index
    $slug = Get-OriginUrlFromIni $xu.config
    if ($xu.config -match '(?m)${BARE_CANDIDATE}') {
      $scope = Get-BareScope -c ("safe.directory=" + $xu.safeDir)
      if ($scope -and (!$xu.linked -or $scope -eq 'worktree')) { Write-BareCheckout $scope; return }
    }
    $global:LASTEXITCODE = 1
    $stRes = Split-GitOutput @(& git -c ("safe.directory=" + $xu.safeDir) --no-optional-locks -c core.fsmonitor=false -c core.quotePath=true @($script:xuExtraArgs) ('--work-tree=' + $xu.safeDir) status --porcelain=v2 --branch --ignore-submodules=all 2>&1)
    if ($LASTEXITCODE -ne 0) {
      $kind = if ($stRes.err -match 'dubious ownership|safe\\.directory|permission denied|access is denied') { 'access-denied' } else { 'exit-' + $LASTEXITCODE }
      Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`t" + $kind + "\`t\`t\`t0\`t0\`t0\`t")
      return
    }
    $b = '(unknown)'; $u = ''; $a = 0; $bh = 0; $dc = 0
    foreach ($ln in $stRes.out) {
      if ($ln.StartsWith('# branch.head ')) { $b = $ln.Substring(14).Trim() }
      elseif ($ln.StartsWith('# branch.upstream ')) { $u = $ln.Substring(18).Trim() }
      elseif ($ln -match '^# branch\\.ab \\+(\\d+)\\s+-(\\d+)') { $a = [int]$Matches[1]; $bh = [int]$Matches[2] }
      elseif (-not $ln.StartsWith('#') -and $ln.Trim() -ne '') { ${countDirty} }
    }
    $gone = ''
    if ($wt -eq '0') {
      $global:LASTEXITCODE = 1
      $refLines = @(& git -c ("safe.directory=" + $xu.safeDir) --no-optional-locks -c core.fsmonitor=false for-each-ref '--format=%(worktreepath)%09%(upstream:track)' refs/heads 2>$null)
      if ($LASTEXITCODE -eq 0) {
        $gc = 0
        foreach ($rl in $refLines) {
          if ([string]$rl -eq "\`t[gone]") { $gc++ }
        }
        $gone = [string]$gc
      }
    }
    Write-Output ("===REPO===\`t" + $d + "\`t" + $wt + "\`tok\`t" + $b + "\`t" + $u + "\`t" + $a + "\`t" + $bh + "\`t" + $dc + "\`t" + $gone + "\`t" + $slug)
  } finally {
    $env:GIT_CONFIG_NOSYSTEM = $null
    $env:GIT_CONFIG_GLOBAL = $null
    $env:GIT_DIR = $null
    $env:GIT_OBJECT_DIRECTORY = $null
    $env:GIT_INDEX_FILE = $null
    Remove-CrossUserGitEnv $xu.priv
  }
}`.trim();
}

export function buildWindowsWorkspaceScript(
  roots: readonly string[],
  maxRepos: number,
  allowCrossUser: boolean,
  dirtyPathLimit: number | undefined,
): string {
  const literalList = roots.map(quotePowerShellLiteral).join(", ");
  const skipList = [...SKIP_DIRS].map(quotePowerShellLiteral).join(",");
  const crossUserHelper = allowCrossUser
    ? [
        buildWindowsCrossUserGuardSnippet(),
        `$script:xuCfgPrefix = "[core]\`n"`,
        "$script:xuExtraArgs = @()",
        "if ($hasGit) {",
        "  $defaults = @{ autocrlf = '^(true|false|input)$'; eol = '^(lf|crlf|native)$' }",
        "  foreach ($key in $defaults.Keys) {",
        '    $v = @(& git config --global --includes --get "core.$key" 2>$null)[-1]',
        '    if ([string]::IsNullOrWhiteSpace($v)) { $v = @(& git config --system --includes --get "core.$key" 2>$null)[-1] }',
        "    $v = ([string]$v).Trim().ToLowerInvariant()",
        `    if ($v -match $defaults[$key]) { $script:xuCfgPrefix += "$key = $v\`n" }`,
        "  }",
        "  foreach ($pk in @('core.excludesFile', 'core.attributesFile')) {",
        "    $global:LASTEXITCODE = 1",
        "    $pv = @(& git config --global --includes --type=path --get $pk 2>$null)",
        "    if ($LASTEXITCODE -ne 0) { $global:LASTEXITCODE = 1; $pv = @(& git config --system --includes --type=path --get $pk 2>$null) }",
        "    if ($LASTEXITCODE -eq 0 -and $pv.Count -le 1) {",
        "      $pStr = if ($pv.Count -eq 1) { [string]$pv[0] } else { '' }",
        "      if ($pStr -eq '' -or ($pStr -notmatch '[\\r\\n\\0]' -and $pStr -notmatch '^([\\\\/]{2}|\\\\\\?\\?\\\\)' -and (Test-Path -LiteralPath $pStr -PathType Leaf))) {",
        '        $script:xuExtraArgs += "-c", "$pk=$pStr"',
        "      }",
        "    }",
        "  }",
        "}",
        "",
      ].join("\n")
    : "";
  const inspectFn = buildWindowsWorkspaceInspectFn(allowCrossUser, dirtyPathLimit);
  const urlHelper = buildWindowsOriginUrlPsHelper(allowCrossUser ? "ini" : "list");
  return `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Continue'
$env:GIT_NO_LAZY_FETCH = '1'
$env:LC_ALL = 'C'
$roots = @(${literalList})
$skip = @(${skipList})
$maxRepos = ${maxRepos}
$repos = [ordered]@{}
function Walk-Dir([string]$dir, [int]$depth) {
  $gitPath = Join-Path $dir '.git'
  if (Test-Path -LiteralPath $gitPath) {
    $repos[$dir] = [int](Test-Path -LiteralPath $gitPath -PathType Leaf)
    return
  }
  if ($depth -ge ${MAX_SCAN_DEPTH}) { return }
  foreach ($child in Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue) {
    if ($repos.Count -gt $maxRepos) { break }
    if ($child.Name.StartsWith('.') -or $skip -contains $child.Name -or $child.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
    Walk-Dir $child.FullName ($depth + 1)
  }
}
foreach ($root in $roots) {
  if ($repos.Count -gt $maxRepos) { break }
  if (-not (Test-Path -LiteralPath $root -PathType Container)) {
    Write-Output ("===UNAVAILABLE===\`t" + $root)
    continue
  }
  Walk-Dir $root 0
}
if ($repos.Count -gt $maxRepos) {
  Write-Output '${TRUNCATED_MARKER}'
  $repos.RemoveAt($maxRepos)
}
$hasGit = $null -ne (Get-Command git -ErrorAction SilentlyContinue)
${crossUserHelper}${urlHelper}
function Split-GitOutput([object[]]$raw) {
  $out, $err = $raw.Where({ $_ -is [string] }, 'Split')
  return @{ out = $out; err = $err -join "\`n" }
}
${buildWindowsBareCheckoutHelpers()}
${inspectFn}
foreach ($dir in $repos.Keys) { Inspect-Repo $dir $repos[$dir] }
`.trim();
}

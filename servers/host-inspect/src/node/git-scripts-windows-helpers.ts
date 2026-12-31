import { BARE_CHECKOUT_KIND } from "../core/git-policy-constants.ts";
import { BARE_INDEX_ARGS, BARE_SCOPE_ARGS } from "./git-discovery.ts";

export function buildWindowsBareCheckoutHelpers(): string {
  return [
    "function Get-BareScope {",
    `  $bare = @(& git --no-optional-locks @args ${BARE_INDEX_ARGS.join(" ")} 2>$null)`,
    "  if ($LASTEXITCODE -ne 0 -or $bare[0] -cne 'true' -or ![IO.File]::Exists($bare[1])) { return }",
    `  $setting = & git --no-optional-locks @args ${BARE_SCOPE_ARGS.join(" ")} 2>$null`,
    "  if ($LASTEXITCODE -eq 0 -and $setting -match '^(local|worktree)\\t') { $Matches[1] }",
    "}",
    "function Write-BareCheckout($scope) {",
    `  Write-Output "===REPO===\`t$d\`t$wt\`t${BARE_CHECKOUT_KIND}\`t\`t\`t0\`t0\`t0\`t\`t$slug\`t$scope"`,
    "}",
  ].join("\n");
}

export function buildWindowsOriginUrlPsHelper(source: "list" | "ini"): string {
  const scrub = `
function Format-SafeOriginUrl([string]$raw) {
  $u = $raw.Trim()
  if ($u -match '^"(.*)"$') { $u = $Matches[1].Trim() }
  if ($u -eq '' -or $u -match '[\\s\\0\\\\]' -or $u -match '^[A-Za-z]:[\\\\/]') { return '' }
  if ($u.Contains('://')) {
    if ($u -notmatch '^(?i)(https?|ssh|git)://') { return '' }
    $u = $u -replace '[?#].*$', ''
    $se = $u.IndexOf('://') + 3
    $sl = $u.IndexOf('/', $se)
    if ($sl -le $se) { return '' }
    $auth = $u.Substring($se, $sl - $se)
    $at = $auth.LastIndexOf('@')
    if ($at -ge 0) { $auth = $auth.Substring($at + 1) }
    if ($auth -eq '') { return '' }
    return ($u.Substring(0, $se) + $auth + $u.Substring($sl))
  }
  if ($u -match '^(?:[A-Za-z0-9._-]+@)?([A-Za-z0-9][A-Za-z0-9._-]*:(?!//)[^ \\t\\r\\n@:\\\\?#]+)$') { return $Matches[1] }
  return ''
}`.trim();
  const extract =
    source === "ini"
      ? `
function Get-OriginUrlFromIni([string[]]$configs) {
  $chosen = ''
  foreach ($cfg in $configs) {
    $ino = $false
    foreach ($ln in ($cfg -split '\\n')) {
      $t = $ln.Trim()
      if ($t.StartsWith('[')) { $ino = ($t -match '(?i)^\\[\\s*remote\\s+"origin"\\s*\\]$'); continue }
      if ($ino -and $t -match '(?i)^url\\s*=\\s*(.+)$') { $chosen = $Matches[1]; break }
    }
  }
  return (Format-SafeOriginUrl $chosen)
}`.trim()
      : `
function Get-OriginUrlFromCfgLines([string[]]$lines) {
  $loc = ''; $wt = ''
  foreach ($ln in $lines) {
    if ($ln -match '^(?i)(local|worktree)\\tremote\\.origin\\.url=(.+)$') {
      if ($Matches[1].ToLowerInvariant() -eq 'worktree') { if ($wt -eq '') { $wt = $Matches[2] } }
      elseif ($loc -eq '') { $loc = $Matches[2] }
    }
  }
  return (Format-SafeOriginUrl $(if ($wt -ne '') { $wt } else { $loc }))
}`.trim();
  return `${scrub}\n${extract}`;
}

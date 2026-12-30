import {
  ALLOWED_BOOL_ALT,
  ALLOWED_BRANCH_KEYS_ALT,
  ALLOWED_CORE_KEYS_ALT,
  ALLOWED_EXTENSIONS_KEYS_ALT,
  ALLOWED_OBJECTFORMAT_ALT,
  ALLOWED_REFSTORAGE_ALT,
  ALLOWED_REMOTE_KEYS_ALT,
  DANGEROUS_KEYS_ALT,
  DANGEROUS_SECTIONS_ALT,
  MAX_CONFIG_BYTES,
  MAX_PACKED_REFS_BYTES,
  MAX_POINTER_BYTES,
  MAX_SHALLOW_BYTES,
} from "../core/git-policy-constants.ts";

export function buildWindowsCrossUserGuardSnippet(): string {
  return `
$script:rpAttr = [IO.FileAttributes]::ReparsePoint
function Get-NoLink([string]$p, [bool]$isDir) {
  $i = Get-Item -LiteralPath $p -Force -ErrorAction Stop
  if (($i.Attributes -band $script:rpAttr) -or ($i.PSIsContainer -ne $isDir)) { return $null }
  return $i
}
function Read-SafePlainCfg([string]$filePath, [bool]$required) {
  if (-not (Test-Path -LiteralPath $filePath)) { return $(if ($required) { $null } else { '' }) }
  try {
    $fi = Get-NoLink $filePath $false
    if ($null -eq $fi -or $fi.Length -gt ${MAX_CONFIG_BYTES}) { return $null }
    $bytes = [IO.File]::ReadAllBytes($fi.FullName)
    if ($bytes -contains [byte]0) { return $null }
    $txt = [Text.Encoding]::UTF8.GetString($bytes)
    if ($txt.Length -gt 0 -and $txt[0] -eq [char]0xFEFF) { $txt = $txt.Substring(1) }
    $sec = 'other'
    $san = [Collections.Generic.List[string]]::new()
    foreach ($phys in ($txt -split '\\r?\\n')) {
      $sb = [Text.StringBuilder]::new()
      $inq = $false; $insec = $false; $atstart = $true
      for ($i = 0; $i -lt $phys.Length; $i++) {
        $ch = $phys[$i]
        if ($ch -eq [char]92) {
          if (($i + 1) -lt $phys.Length) { [void]$sb.Append($ch).Append($phys[$i + 1]); $atstart = $false; $i++; continue }
          return $null
        }
        if (-not $inq -and ($ch -eq '#' -or $ch -eq ';')) { break }
        if ($ch -eq '"') { $inq = -not $inq; $atstart = $false; [void]$sb.Append($ch); continue }
        if ($insec -and -not $inq -and $ch -eq ']') { [void]$sb.Append("]\`n"); $insec = $false; $atstart = $true; continue }
        if ($atstart -and $ch -ne ' ' -and $ch -ne "\`t") { if ($ch -eq '[') { $insec = $true }; $atstart = $false }
        [void]$sb.Append($ch)
      }
      foreach ($ln in ($sb.ToString() -split '\\n')) {
        $t = $ln.Trim()
        if ($t -eq '') { continue }
        if ($t.StartsWith('[')) {
          if ($t -match '(?i)^\\[\\s*(${DANGEROUS_SECTIONS_ALT})([\\s"\\].]|$)' -or $t -match '(?i)^\\[\\s*lfs(\\s*\\.\\s*|\\s+")extension([."\\]]|\\s|$)') { return $null }
          if ($t -match '(?i)^\\[\\s*core\\s*\\]$') { $sec = 'core'; $san.Add($t) }
          elseif ($t -match '(?i)^\\[\\s*extensions\\s*\\]$') { $sec = 'extensions'; $san.Add($t) }
          elseif ($t -match '(?i)^\\[\\s*remote\\s+"([^"\\\\]|\\\\.)+"\\s*\\]$') { $sec = 'remote'; $san.Add($t) }
          elseif ($t -match '(?i)^\\[\\s*branch\\s+"([^"\\\\]|\\\\.)+"\\s*\\]$') { $sec = 'branch'; $san.Add($t) }
          else { $sec = 'other' }
          continue
        }
        $eq = $t.IndexOf('=')
        $k = if ($eq -ge 0) { $t.Substring(0, $eq).Trim() } else { $t }
        $v = if ($eq -ge 0) { $t.Substring($eq + 1).Trim() } else { '' }
        if ($k -match '(?i)^([a-z0-9.-]*\\.)?(${DANGEROUS_KEYS_ALT})$' -or $k -match '(?i)(^|\\.)lfs\\.extension(\\.|$)') { return $null }
        if ($sec -eq 'extensions' -and $k -match '(?i)^refstorage$' -and ($eq -lt 0 -or $v -notmatch '(?i)^(${ALLOWED_REFSTORAGE_ALT})$')) { return $null }
        if ($sec -eq 'extensions' -and $k -match '(?i)^objectformat$' -and ($eq -lt 0 -or $v -notmatch '(?i)^(${ALLOWED_OBJECTFORMAT_ALT})$')) { return $null }
        if ($sec -eq 'extensions' -and $k -match '(?i)^worktreeconfig$' -and $eq -ge 0 -and $v -notmatch '(?i)^(${ALLOWED_BOOL_ALT})$') { return $null }
        $keep = ($sec -eq 'core' -and $k -match '(?i)^(${ALLOWED_CORE_KEYS_ALT})$') -or ($sec -eq 'extensions' -and $k -match '(?i)^(${ALLOWED_EXTENSIONS_KEYS_ALT})$') -or ($sec -eq 'remote' -and $k -match '(?i)^(${ALLOWED_REMOTE_KEYS_ALT})$') -or ($sec -eq 'branch' -and $k -match '(?i)^(${ALLOWED_BRANCH_KEYS_ALT})$')
        if ($keep) { $san.Add("\`t" + $t) }
      }
    }
    return (($san -join "\`n") + "\`n")
  } catch { return $null }
}
function Read-SmallPtr([string]$p) {
  $fi = Get-NoLink $p $false
  if ($null -eq $fi -or $fi.Length -gt ${MAX_POINTER_BYTES}) { return $null }
  $v = ([IO.File]::ReadAllText($fi.FullName, [Text.Encoding]::UTF8)).Trim()
  if ($v -eq '' -or $v.Contains([char]0) -or $v -match '[\\r\\n]') { return $null }
  return $v
}
function New-CrossUserGitEnv([string]$d) {
  try {
    $isWt = $false
    $gp = Join-Path $d '.git'
    $gi = Get-Item -LiteralPath $gp -Force -ErrorAction Stop
    if ($gi.Attributes -band $script:rpAttr) { return $null }
    if ($gi.PSIsContainer) {
      if (Test-Path -LiteralPath (Join-Path $gp 'commondir')) { return $null }
      $gd = $gp; $cm = $gp
      $san = Read-SafePlainCfg (Join-Path $cm 'config') $true
      $wtSan = Read-SafePlainCfg (Join-Path $gd 'config.worktree') $false
      if ($null -eq $san -or $null -eq $wtSan) { return $null }
    } else {
      $raw = Read-SmallPtr $gp
      if ($null -eq $raw -or $raw -notmatch '^gitdir:\\s*(.+)$') { return $null }
      $rg = $Matches[1].Trim()
      if ($rg -eq '' -or $rg -match '^([\\\\/]{2}|\\\\\\?\\?\\\\)' -or $rg -match '(^|[\\\\/])\\.\\.([\\\\/]|$)') { return $null }
      $gd = [IO.Path]::GetFullPath($(if ([IO.Path]::IsPathRooted($rg)) { $rg } else { Join-Path $d $rg }))
      if ($gd -match '^([\\\\/]{2}|\\\\\\?\\?\\\\)' -or $null -eq (Get-NoLink $gd $true)) { return $null }
      $cmf = Join-Path $gd 'commondir'
      if (Test-Path -LiteralPath $cmf) {
        $rc = Read-SmallPtr $cmf
        if ($null -eq $rc) { return $null }
        $cm = [IO.Path]::GetFullPath((Join-Path $gd $rc)).TrimEnd('\\', '/')
        if (-not $gd.TrimEnd('\\', '/').StartsWith($cm + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { return $null }
        if ($null -eq (Get-NoLink $cm $true)) { return $null }
        $isWt = $true
        $san = Read-SafePlainCfg (Join-Path $cm 'config') $true
        if ($null -eq $san -or $null -eq (Read-SafePlainCfg (Join-Path $gd 'config') $false)) { return $null }
      } else {
        $cm = $gd
        $san = Read-SafePlainCfg (Join-Path $cm 'config') $true
        if ($null -eq $san) { return $null }
      }
      $wtSan = Read-SafePlainCfg (Join-Path $gd 'config.worktree') $false
      if ($null -eq $wtSan) { return $null }
    }
    if ($isWt -and ((Test-Path -LiteralPath (Join-Path $cm 'reftable')) -or (Test-Path -LiteralPath (Join-Path $gd 'reftable')))) { return $null }
    $head = Get-NoLink (Join-Path $gd 'HEAD') $false
    $objs = Get-NoLink (Join-Path $cm 'objects') $true
    $refs = Get-NoLink (Join-Path $cm 'refs') $true
    if ($null -eq $head -or $head.Length -gt ${MAX_POINTER_BYTES} -or $null -eq $objs -or $null -eq $refs) { return $null }
    $objInfo = Join-Path $objs.FullName 'info'
    if (Test-Path -LiteralPath $objInfo) {
      if ($null -eq (Get-NoLink $objInfo $true)) { return $null }
      if (Test-Path -LiteralPath (Join-Path $objInfo 'alternates')) { return $null }
    }
    $idxPath = Join-Path $gd 'index'
    $hasIdx = Test-Path -LiteralPath $idxPath
    if ($hasIdx -and $null -eq (Get-NoLink $idxPath $false)) { return $null }
    $priv = Join-Path ([IO.Path]::GetTempPath()) ('hi-git-' + [guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($priv)
    try {
      if ([IO.Path]::DirectorySeparatorChar -eq [char]92) {
        $acl = New-Object Security.AccessControl.DirectorySecurity
        $acl.SetAccessRuleProtection($true, $false)
        $me = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $sys = New-Object Security.Principal.SecurityIdentifier([Security.Principal.WellKnownSidType]::LocalSystemSid, $null)
        $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
        $prop = [Security.AccessControl.PropagationFlags]::None
        $allow = [Security.AccessControl.AccessControlType]::Allow
        $full = [Security.AccessControl.FileSystemRights]::FullControl
        $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($me, $full, $inherit, $prop, $allow)))
        $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sys, $full, $inherit, $prop, $allow)))
        Set-Acl -LiteralPath $priv -AclObject $acl -ErrorAction Stop
        if (-not (Get-Acl -LiteralPath $priv -ErrorAction Stop).AreAccessRulesProtected) { throw 'acl not protected' }
        if ($null -eq (Get-NoLink $priv $true) -or @(Get-ChildItem -LiteralPath $priv -Force).Count -ne 0) { throw 'bad priv' }
      }
      $cfgBody = $(if ($null -ne $script:xuCfgPrefix) { $script:xuCfgPrefix } else { '' }) + $san
      [IO.File]::WriteAllText((Join-Path $priv 'config'), $cfgBody, [Text.UTF8Encoding]::new($false))
      if ($wtSan -ne '') {
        [IO.File]::WriteAllText((Join-Path $priv 'config.worktree'), $wtSan, [Text.UTF8Encoding]::new($false))
      }
      [IO.File]::Copy($head.FullName, (Join-Path $priv 'HEAD'), $true)
      $pk = Join-Path $cm 'packed-refs'
      if (Test-Path -LiteralPath $pk) {
        $pkFi = Get-NoLink $pk $false
        if ($null -eq $pkFi -or $pkFi.Length -gt ${MAX_PACKED_REFS_BYTES}) { throw 'bad packed-refs' }
        [IO.File]::Copy($pkFi.FullName, (Join-Path $priv 'packed-refs'), $true)
      }
      $sh = Join-Path $cm 'shallow'
      if (Test-Path -LiteralPath $sh) {
        $shFi = Get-NoLink $sh $false
        if ($null -eq $shFi -or $shFi.Length -gt ${MAX_SHALLOW_BYTES}) { throw 'bad shallow' }
        [IO.File]::Copy($shFi.FullName, (Join-Path $priv 'shallow'), $true)
      }
      $infoDir = Join-Path $cm 'info'
      if (Test-Path -LiteralPath $infoDir) {
        if ($null -eq (Get-NoLink $infoDir $true)) { throw 'bad info' }
        foreach ($inf in @('exclude', 'attributes')) {
          $srcInf = Join-Path $infoDir $inf
          if (Test-Path -LiteralPath $srcInf) {
            $infFi = Get-NoLink $srcInf $false
            if ($null -eq $infFi -or $infFi.Length -gt ${MAX_CONFIG_BYTES}) { throw 'bad info file' }
            $privInfo = Join-Path $priv 'info'
            [void](New-Item -ItemType Directory -Path $privInfo -Force)
            [IO.File]::Copy($infFi.FullName, (Join-Path $privInfo $inf), $true)
          }
        }
      }
      $lt = if ([IO.Path]::DirectorySeparatorChar -eq [char]92) { 'Junction' } else { 'SymbolicLink' }
      [void](New-Item -ItemType $lt -Path (Join-Path $priv 'refs') -Target $refs.FullName)
      $rt = Join-Path $cm 'reftable'
      if (Test-Path -LiteralPath $rt) {
        $rtDi = Get-NoLink $rt $true
        if ($null -eq $rtDi) { throw 'bad reftable' }
        [void](New-Item -ItemType $lt -Path (Join-Path $priv 'reftable') -Target $rtDi.FullName)
      }
      $wts = Join-Path $cm 'worktrees'
      if (Test-Path -LiteralPath $wts) {
        $wtDi = Get-NoLink $wts $true
        if ($null -eq $wtDi) { throw 'bad worktrees' }
        [void](New-Item -ItemType $lt -Path (Join-Path $priv 'worktrees') -Target $wtDi.FullName)
      }
      return [pscustomobject]@{
        priv = $priv
        linked = $isWt
        config = @($san, $wtSan)
        safeDir = ([IO.Path]::GetFullPath($d).TrimEnd('\\', '/').Replace('\\', '/'))
        objects = $objs.FullName
        index = $(if ($hasIdx) { $idxPath } else { Join-Path $priv 'index' })
      }
    } catch {
      Remove-CrossUserGitEnv $priv
      return $null
    }
  } catch { return $null }
}
function Remove-CrossUserGitEnv([string]$priv) {
  if ([string]::IsNullOrWhiteSpace($priv) -or -not (Test-Path -LiteralPath $priv)) { return }
  foreach ($lk in @('refs', 'reftable', 'worktrees')) {
    $lp = Join-Path $priv $lk
    if (Test-Path -LiteralPath $lp) {
      try {
        if ([IO.Path]::DirectorySeparatorChar -eq [char]92) { [IO.Directory]::Delete($lp, $false) }
        else { Remove-Item -LiteralPath $lp -Force -ErrorAction SilentlyContinue }
      } catch {}
    }
  }
  try { [IO.Directory]::Delete($priv, $true) } catch { Remove-Item -LiteralPath $priv -Recurse -Force -ErrorAction SilentlyContinue }
}
`.trim();
}

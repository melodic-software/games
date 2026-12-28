param(
    [string]$BasePath = "$env:APPDATA\Microsoft\Windows",
    [string]$StatePath = "$env:LOCALAPPDATA\AgentBrowserShell.json",
    [string]$RunName = (Split-Path $PSScriptRoot -Leaf)
)

$anyRun = 'capture-\d+-\w+'
$shellMutexName = 'Local\AgentBrowserShellFiles'
$shellMutexMilliseconds = 30000

function Invoke-ShellTurn {
    param([scriptblock]$Work)
    $mutex = [Threading.Mutex]::new($false, $shellMutexName)
    try {
        try { $isHeld = $mutex.WaitOne($shellMutexMilliseconds) }
        catch [Threading.AbandonedMutexException] { $isHeld = $true }
        if (-not $isHeld) { throw "No turn at the shell files within $shellMutexMilliseconds ms." }
        try { & $Work }
        finally { $mutex.ReleaseMutex() }
    }
    finally { $mutex.Dispose() }
}

# Why: owners can finish in either order, so the baseline must outlive the first owner's run folder.
function Update-RunState {
    param([string]$Path, [scriptblock]$Change, [switch]$Leaving)
    Invoke-ShellTurn {
        $state = if ([IO.File]::Exists($Path)) {
            ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($Path)) -AsHashtable
        } else { @{ Runs = @{} } }

        if ($Leaving) {
            if (-not $state.Runs.Contains($RunName)) { return }
            $state.Runs.Remove($RunName)
            & $Change $state
        } else {
            # Why: a killed owner cannot unregister, so prune dead PIDs to avoid carrying stale snapshots.
            foreach ($name in @($state.Runs.Keys)) {
                if (-not (Get-Process -Id $state.Runs[$name] -ErrorAction SilentlyContinue)) {
                    $state.Runs.Remove($name)
                }
            }
            & $Change $state
            $state.Runs[$RunName] = $PID
        }
        if ($state.Runs.Count -eq 0) {
            [IO.File]::Delete($Path)
        } else {
            # Why: atomic write-and-move ensures an abandoned mutex leaves the next owner a complete snapshot.
            $pending = "$Path.new"
            [IO.File]::WriteAllText($pending, (ConvertTo-Json $state -Compress))
            [IO.File]::Move($pending, $Path, $true)
        }
    }
}

function Get-ShellFile {
    $folders = @{
        'Recent\CustomDestinations' = '*'
        'Start Menu\Programs' = '*Firefox*.lnk'
    }
    foreach ($folder in $folders.Keys) {
        try { [IO.Directory]::GetFiles((Join-Path $BasePath $folder), $folders[$folder]) }
        catch [IO.DirectoryNotFoundException] { continue }
    }
}

function Test-Mention {
    param([byte[]]$Bytes, [string]$Pattern)
    $utf16 = [Text.Encoding]::Unicode
    $shifted = $utf16.GetString($Bytes, [Math]::Min(1, $Bytes.Length), [Math]::Max(0, $Bytes.Length - 1))
    $readings = $utf16.GetString($Bytes), $shifted, [Text.Encoding]::Latin1.GetString($Bytes)
    @($readings -match "(?<![\w-])$Pattern(?![\w-])").Count -gt 0
}

function Read-ShellFile {
    param([string]$Path)
    try { , [IO.File]::ReadAllBytes($Path) }
    catch [IO.FileNotFoundException] { $null }
}

function Save-ShellFile {
    Update-RunState $StatePath {
        param($state)
        $first = $state.Runs.Count -eq 0
        if ($first) { $state.Files = @{} }
        foreach ($file in Get-ShellFile) {
            $bytes = Read-ShellFile $file
            if ($null -ne $bytes -and -not (Test-Mention $bytes $anyRun)) {
                $state.Files[$file] = [Convert]::ToBase64String($bytes)
            } elseif ($first) {
                # Why: a pre-existing file with no clean copy is still the user's file and must not be deleted.
                $state.Files[$file] = $null
            }
        }
    }
}

function Restore-ShellFile {
    Update-RunState $StatePath -Leaving -Change {
        param($state)
        $own = [regex]::Escape($RunName)
        foreach ($file in Get-ShellFile) {
            $bytes = Read-ShellFile $file
            if ($null -eq $bytes -or -not (Test-Mention $bytes $own)) { continue }
            if (-not $state.Files.Contains($file)) {
                [IO.File]::Delete($file)
            } elseif ($null -ne $state.Files[$file]) {
                [IO.File]::WriteAllBytes($file, [Convert]::FromBase64String($state.Files[$file]))
            }
        }
    }
}
